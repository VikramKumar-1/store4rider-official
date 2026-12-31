import { Worker, Job } from "bullmq";
import mongoose from "mongoose";
import { sendEmail } from "../email/ses";
import { logger } from "../utils/logger";
import { connectToDatabase } from "../database/connection";
import { createWorkerRedisConnection } from "./redis-connection";
import type { EmailNotificationMeta } from "./email.queue";

const ALLOWED_ISSUE_KEYS = new Set([
  "confirmed_email",
  "invoice_email",
  "shipped_email",
  "destination_hub_email",
  "delivered_email",
  "cancelled_email",
  "payment_failed_email",
  "service_review_email",
  "product_review_email",
]);

const ALLOWED_ORDER_SENT_AT_FIELDS = new Set([
  "confirmedEmailSentAt",
  "shippedEmailSentAt",
  "deliveredEmailSentAt",
  "cancelledEmailSentAt",
  "paymentFailedEmailSentAt",
  "serviceReviewEmailSentAt",
  "productReviewEmailSentAt",
]);

const ALLOWED_SHIPMENT_SENT_AT_FIELDS = new Set(["destinationHubEmailSentAt"]);

async function recordAsyncEmailOutcome(
  job: Job,
  outcome: "completed" | "failed",
  errorMessage?: string
): Promise<void> {
  const meta = job?.data?.notificationMeta as EmailNotificationMeta | undefined;
  const orderId = String(meta?.orderId || "").trim();
  const shipmentId = String(meta?.shipmentId || "").trim();
  const issueKey = String(meta?.issueKey || "").trim();
  if (!issueKey || !ALLOWED_ISSUE_KEYS.has(issueKey) || (!orderId && !shipmentId)) return;

  const recipient = String(job?.data?.to || "").trim();
  const label = String(meta?.label || issueKey).trim();

  try {
    if (mongoose.connection?.readyState !== 1) {
      await connectToDatabase();
    }
    if (mongoose.connection?.readyState !== 1) return;

    const { OrderModel } = await import("../../modules/order/order.model");
    const { adminEventHub } = await import("../events/adminEventHub");

    if (outcome === "completed") {
      if (orderId && mongoose.Types.ObjectId.isValid(orderId)) {
        await OrderModel.updateOne(
          { _id: orderId },
          {
            $unset: { [`notificationIssues.${issueKey}`]: 1 },
            ...(recipient
              ? {
                  $push: {
                    notes: {
                      text: `[Email Sent] ${label} sent to ${recipient}`,
                      author: "system",
                      timestamp: new Date(),
                    },
                  },
                }
              : {}),
          }
        ).catch(() => {});
        adminEventHub.publish("ORDER_UPDATED", { orderId, orderNumber: meta?.orderNumber });
      }
      if (shipmentId && mongoose.Types.ObjectId.isValid(shipmentId)) {
        adminEventHub.publish("SHIPMENT_UPDATED", {
          orderId,
          orderNumber: meta?.orderNumber,
          shipmentId,
        });
      }
      return;
    }

    // Final failure after all retry attempts exhausted: roll back sentAt timestamp and record reason.
    const cleanErr = String(errorMessage || "Email delivery failed").slice(0, 240);
    if (
      shipmentId &&
      meta?.sentAtField &&
      ALLOWED_SHIPMENT_SENT_AT_FIELDS.has(meta.sentAtField) &&
      mongoose.Types.ObjectId.isValid(shipmentId)
    ) {
      const { ShipmentModel } = await import("../../modules/shipping/shipment.model");
      await ShipmentModel.updateOne(
        { _id: shipmentId },
        { $unset: { [meta.sentAtField]: 1 } }
      ).catch(() => {});
      adminEventHub.publish("SHIPMENT_UPDATED", {
        orderId,
        orderNumber: meta?.orderNumber,
        shipmentId,
      });
    }

    if (orderId && mongoose.Types.ObjectId.isValid(orderId)) {
      const updateOps: Record<string, any> = {
        $set: {
          [`notificationIssues.${issueKey}`]: {
            status: "failed",
            reason: cleanErr,
            at: new Date(),
          },
        },
        $push: {
          notes: {
            text: `[Email Failed] ${label}: ${cleanErr}`,
            author: "system",
            timestamp: new Date(),
          },
        },
      };
      if (
        !shipmentId &&
        meta?.sentAtField &&
        ALLOWED_ORDER_SENT_AT_FIELDS.has(meta.sentAtField)
      ) {
        updateOps.$unset = { [meta.sentAtField]: 1 };
      }
      await OrderModel.updateOne({ _id: orderId }, updateOps).catch(() => {});
      adminEventHub.publish("ORDER_UPDATED", { orderId, orderNumber: meta?.orderNumber });
    }
  } catch (err: any) {
    logger.warn(`[EmailWorker] Failed to persist async email outcome for ${issueKey}: ${err?.message || err}`);
  }
}

export const emailWorker = new Worker(
  "emailQueue",
  async (job: Job) => {
    const { to, subject, html, attachments } = job.data;
    logger.info(`Processing email job for ${to}...`);
    const parsedAttachments = attachments?.map((att: any) => ({
      filename: att.filename,
      content: att.encoding === "base64" || typeof att.content === "string"
        ? Buffer.from(att.content, "base64")
        : att.content,
      contentType: att.contentType,
      ...(att.cid ? { cid: att.cid } : {}),
    }));
    await sendEmail(to, subject, html, parsedAttachments);
  },
  {
    connection: createWorkerRedisConnection("emailWorker"),
    concurrency: 5,
    limiter: {
      max: 10,
      duration: 1000,
    },
  }
);

emailWorker.on("completed", (job: Job) => {
  logger.info(`Email job ${job.id} has completed successfully!`);
  void recordAsyncEmailOutcome(job, "completed");
});

emailWorker.on("failed", (job: Job | undefined, err: Error) => {
  logger.error(`Email job ${job?.id} failed with reason: ${err.message}`);
  if (!job) return;
  const maxAttempts = Number(job.opts?.attempts || 1);
  if (job.attemptsMade >= maxAttempts) {
    void recordAsyncEmailOutcome(job, "failed", err.message);
  }
});

emailWorker.on("error", (err: Error) => {
  logger.error(`[EmailWorker] Worker error: ${err?.message || err}`);
});
