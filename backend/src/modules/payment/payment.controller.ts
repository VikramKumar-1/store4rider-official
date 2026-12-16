import { NextRequest } from "next/server";
import { PaymentService } from "./payment.service";
import { ApiResponse } from "../../core/response/ApiResponse";
import { logger } from "../../core/utils/logger";

export class PaymentController {
  
  static async handleWebhook(req: NextRequest, { params }: { params: { gateway: string } }) {
    const gateway = params.gateway;
    const startedAt = Date.now();
    
    // Read raw body for validation
    const rawBody = await req.text();
    const headers: Record<string, string> = {};
    req.headers.forEach((val, key) => { headers[key.toLowerCase()] = val; });

    logger.info(
      { event: "payment.webhook.received", gateway, bodyBytes: rawBody.length },
      `Payment webhook received for ${gateway}`
    );

    try {
      await PaymentService.processWebhook(gateway, rawBody, "", headers);
      logger.info(
        { event: "payment.webhook.succeeded", gateway, durationMs: Date.now() - startedAt },
        `Payment webhook processed for ${gateway}`
      );
      return ApiResponse.success(null, "Webhook processed successfully");
    } catch (err: any) {
      const statusCode = err?.statusCode || 500;
      const logPayload = {
        event: "payment.webhook.failed",
        gateway,
        statusCode,
        durationMs: Date.now() - startedAt,
        error: err?.message || "Unknown webhook error",
      };
      if (statusCode >= 500) {
        logger.error(logPayload, `Payment webhook error for ${gateway}: ${err?.message}`);
      } else {
        logger.warn(logPayload, `Payment webhook rejected for ${gateway}: ${err?.message}`);
      }
      return ApiResponse.error(err.message, statusCode);
    }
  }

  static async getPaymentStatus(req: NextRequest, { params }: { params: { id: string } }) {
    const paymentId = params.id;
    try {
      const { extractUserFromAuth } = await import("../../core/middlewares/auth");
      const userId = extractUserFromAuth(req);
      const status = await PaymentService.getPaymentStatus(paymentId, userId);
      return ApiResponse.success(status, "Payment status fetched");
    } catch (err: any) {
      const statusCode = err?.statusCode || 500;
      if (statusCode >= 500) {
        logger.error(
          { event: "payment.status.error", paymentId, statusCode, error: err?.message },
          `Failed fetching payment status for ${paymentId}`
        );
      }
      return ApiResponse.error(err.message, statusCode);
    }
  }
}
