import { NextResponse } from "next/server";
import { AppError } from "../errors/AppError";
import { ApiResponse } from "../response/ApiResponse";
import { logger } from "../utils/logger";
import { formatRateLimitMessage } from "@store4riders/shared-utils";

const INFRASTRUCTURE_ERROR_NAMES = new Set([
  "MongooseServerSelectionError",
  "MongoNetworkError",
  "MongoNotConnectedError",
  "MongoTopologyClosedError",
  "MongoServerError",
]);

const INFRASTRUCTURE_ERROR_PATTERN =
  /(?:ECONNREFUSED|ETIMEDOUT|ENOTFOUND|ECONNRESET|EAI_AGAIN|ENETUNREACH|bufferCommands|before initial connection is complete|ReplicaSetNoPrimary|Topology is closed|Client must be connected|MongoDB connection is not ready)/i;

function isInfrastructureError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (INFRASTRUCTURE_ERROR_NAMES.has(error.name)) return true;
  return INFRASTRUCTURE_ERROR_PATTERN.test(error.message);
}

export const errorHandler = (error: unknown): NextResponse => {
  if (error instanceof AppError) {
    if (error.statusCode >= 500) {
      logger.error({ event: "app.error", statusCode: error.statusCode, error: error.message }, `AppError (${error.statusCode}): ${error.message}`);
    } else if (error.statusCode >= 400 && error.statusCode !== 404 && error.statusCode !== 401) {
      logger.warn({ event: "app.client_error", statusCode: error.statusCode, error: error.message }, `AppError (${error.statusCode}): ${error.message}`);
    }
    const retryAfterSeconds = (error as { retryAfterSeconds?: number }).retryAfterSeconds;
    if (error.statusCode === 429 && typeof retryAfterSeconds === "number" && retryAfterSeconds > 0) {
      const roundedRetry = Math.ceil(retryAfterSeconds);
      const formattedMessage = formatRateLimitMessage(error.message, roundedRetry);
      const res = NextResponse.json(
        {
          success: false,
          error: formattedMessage,
          retryAfterSeconds: roundedRetry,
          statusCode: 429,
          timestamp: new Date().toISOString(),
        },
        { status: 429 }
      );
      res.headers.set("Retry-After", String(roundedRetry));
      res.headers.set("Access-Control-Expose-Headers", "Retry-After");
      return res;
    }
    return ApiResponse.error(error.message, error.statusCode);
  }

  // Mongoose CastError (e.g. invalid ObjectId)
  if (error instanceof Error && error.name === "CastError") {
    return ApiResponse.error("Invalid ID format", 400);
  }

  // Mongoose Schema ValidationError
  if (error instanceof Error && error.name === "ValidationError") {
    return ApiResponse.error(error.message, 400);
  }

  // MongoDB Duplicate Key Error (E11000)
  if (typeof error === "object" && error !== null && (error as any).code === 11000) {
    const dupFields = Object.keys((error as any).keyPattern || {});
    const fieldLabel = dupFields[0] || "value";
    return ApiResponse.error(
      `Duplicate ${fieldLabel} already exists. Please use a unique value.`,
      409
    );
  }

  // JWT errors
  if (error instanceof Error && (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError")) {
    return ApiResponse.error("Invalid or expired authentication token", 401);
  }

  // Zod validation errors, if thrown manually or via interceptor
  if (error instanceof Error && error.name === "ZodError") {
    try {
      const parsed = JSON.parse(error.message);
      if (Array.isArray(parsed)) {
        const errorMsg = parsed
          .map((issue: any) => issue.message || `${issue.path?.join(".") || "field"}: invalid`)
          .join(", ");
        return ApiResponse.error(errorMsg, 400);
      }
      return ApiResponse.error(typeof parsed === "string" ? parsed : error.message, 400);
    } catch {
      return ApiResponse.error(error.message, 400);
    }
  }

  logger.error("Unhandled Exception:", error);
  // Never leak raw database, connection, or internal stack errors to client UI/toasts
  if (isInfrastructureError(error)) {
    return ApiResponse.error("Service temporarily unavailable. Please try again in a moment.", 503);
  }

  return ApiResponse.error("Something went wrong on our end. Please try again shortly.", 500);
};
