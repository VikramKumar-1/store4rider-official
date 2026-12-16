import pino from "pino";
import { getRequestContext } from "./requestContext";

const isDev = process.env.NODE_ENV !== "production";

/**
 * Singleton pino logger instance.
 * Uses pino-pretty in development for better readability and injects requestId when in an HTTP context.
 */
export const logger = pino({
  level: process.env.LOG_LEVEL || "info",
  mixin() {
    const ctx = getRequestContext();
    return ctx?.requestId ? { requestId: ctx.requestId } : {};
  },
  redact: {
    paths: [
      "password",
      "currentPassword",
      "newPassword",
      "token",
      "accessToken",
      "refreshToken",
      "secret",
      "apiKey",
      "otp",
      "authorization",
      "cookie",
      "hash",
      "checksum",
      "encResp",
      "workingKey",
      "accessCode",
      "salt",
      "cardNumber",
      "cvv",
      "vpa",
      "upiId",
      "*.password",
      "*.currentPassword",
      "*.newPassword",
      "*.token",
      "*.accessToken",
      "*.refreshToken",
      "*.secret",
      "*.apiKey",
      "*.otp",
      "*.authorization",
      "*.cookie",
      "*.hash",
      "*.checksum",
      "*.encResp",
      "*.workingKey",
      "*.accessCode",
      "*.salt",
      "*.cardNumber",
      "*.cvv",
      "*.vpa",
      "*.upiId",
      "req.headers.authorization",
      "req.headers.cookie",
      "headers.authorization",
      "headers.cookie",
    ],
    censor: "[REDACTED]",
  },
  transport: isDev
    ? {
        target: "pino-pretty",
        options: {
          colorize: true,
          ignore: "pid,hostname",
        },
      }
    : undefined,
});
