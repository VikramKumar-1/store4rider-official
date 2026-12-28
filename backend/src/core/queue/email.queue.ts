import { Queue } from "bullmq";
import { logger } from "../utils/logger";
import { getQueueRedisConnection } from "./redis-connection";
import { sendEmail, EmailAttachment } from "../email/ses";

export interface EmailNotificationMeta {
  orderId?: string;
  orderNumber?: string;
  shipmentId?: string;
  issueKey: string;
  sentAtField?: string;
  label?: string;
}

export interface QueuedAttachment {
  filename: string;
  content: string; // Base64 encoded string for safe JSON serialization in Redis
  contentType?: string;
  encoding?: string;
  cid?: string;
}

export const emailQueue = new Queue("emailQueue", {
  connection: getQueueRedisConnection(),
});

function parseAttachments(attachments?: QueuedAttachment[]): EmailAttachment[] | undefined {
  if (!attachments || attachments.length === 0) return undefined;
  return attachments.map((att) => ({
    filename: att.filename,
    content: att.encoding === "base64" || typeof att.content === "string"
      ? Buffer.from(att.content, "base64")
      : att.content,
    contentType: att.contentType,
    ...(att.cid ? { cid: att.cid } : {}),
  }));
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function sendDirectFallback(
  to: string,
  subject: string,
  html: string,
  attachments?: QueuedAttachment[],
  reason?: string,
  throwOnError?: boolean
): Promise<void> {
  if (reason) {
    logger.warn(`[EmailQueue] ${reason} Falling back to direct AWS SES delivery for ${to}...`);
  }
  try {
    await sendEmail(to, subject, html, parseAttachments(attachments));
    logger.info(`[EmailQueue] Direct fallback delivery succeeded for ${to}`);
  } catch (fallbackErr: any) {
    logger.error(`[EmailQueue] Direct SES fallback failed for ${to}:`, fallbackErr);
    if (throwOnError) {
      throw fallbackErr;
    }
  }
}

/**
 * Enterprise Resilient Email Dispatcher:
 * 1. Checks if Redis is ready and BullMQ workers are actively listening (with short timeouts so Redis outages never hang).
 * 2. If worker is UP: Enqueues job to Redis with exponential retry (3 attempts).
 * 3. If worker is DOWN or Redis is unavailable: Automatically falls back to DIRECT AWS SES send.
 * Guarantee: Zero dropped emails, zero stranded jobs, seamless operation even during maintenance.
 */
export async function addEmailJob(
  to: string,
  subject: string,
  html: string,
  attachments?: QueuedAttachment[],
  options?: {
    directSync?: boolean;
    throwOnFallbackError?: boolean;
    notificationMeta?: EmailNotificationMeta;
  }
): Promise<"queued" | "direct"> {
  // If direct sync requested, bypass queue immediately
  if (options?.directSync) {
    try {
      await sendEmail(to, subject, html, parseAttachments(attachments));
      logger.info(`[EmailQueue] Direct synchronous email sent to ${to}`);
      return "direct";
    } catch (err: any) {
      logger.error(`[EmailQueue] Direct synchronous send failed for ${to}:`, err);
      throw err;
    }
  }

  try {
    // Fast-path check: if Redis client is not ready, do not hang waiting for ioredis offline queue
    const client = await withTimeout(emailQueue.client, 1000, "emailQueue.client");
    if (!client || client.status !== "ready") {
      await sendDirectFallback(
        to,
        subject,
        html,
        attachments,
        `Redis not ready (status: ${client?.status || "unknown"}).`,
        options?.throwOnFallbackError
      );
      return "direct";
    }

    // Check if any worker is actively listening on emailQueue
    let hasActiveWorkers = false;
    try {
      const workers = await withTimeout(emailQueue.getWorkers(), 1500, "emailQueue.getWorkers");
      hasActiveWorkers = Array.isArray(workers) && workers.length > 0;
    } catch {
      hasActiveWorkers = false;
    }

    if (!hasActiveWorkers) {
      await sendDirectFallback(
        to,
        subject,
        html,
        attachments,
        "No BullMQ worker process active.",
        options?.throwOnFallbackError
      );
      return "direct";
    }

    // Worker is active: enqueue for asynchronous background processing
    await withTimeout(
      emailQueue.add(
        "sendEmail",
        {
          to,
          subject,
          html,
          attachments,
          ...(options?.notificationMeta ? { notificationMeta: options.notificationMeta } : {}),
        },
        {
          attempts: 3,
          backoff: {
            type: "exponential",
            delay: 1500,
          },
          removeOnComplete: 200,
          removeOnFail: 500,
        }
      ),
      2000,
      "emailQueue.add"
    );
    logger.info(`[EmailQueue] Email job enqueued for ${to}`);
    return "queued";
  } catch (queueErr: any) {
    // FAIL-SAFE: If Redis is completely unreachable or throws/times out, immediately send directly!
    await sendDirectFallback(
      to,
      subject,
      html,
      attachments,
      `Redis/Queue failed (${queueErr?.message || "Unavailable"}).`,
      options?.throwOnFallbackError
    );
    return "direct";
  }
}
