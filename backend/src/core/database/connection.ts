import mongoose from "mongoose";
import dns from "node:dns";
import { logger } from "../utils/logger";
import { runtimeMetrics } from "../utils/runtimeMetrics";

// Export transaction helpers
export { supportsTransactions, withTransactionSafe } from "./transaction";

const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

// Ensure IPv4 is prioritized in dual-stack environments
try {
  if (typeof (dns as any).setDefaultResultOrder === "function") {
    (dns as any).setDefaultResultOrder("ipv4first");
  }
} catch {
  // Ignore
}

let cached = (global as any).mongoose;

if (!cached) {
  cached = (global as any).mongoose = { conn: null, promise: null, listenersBound: false };
}

/**
 * Clears the cached Mongoose connection handle so the next `connectToDatabase()`
 * establishes a fresh connection after a network/socket drop.
 */
export function resetDatabaseConnectionCache() {
  cached.conn = null;
  cached.promise = null;
}

/**
 * Connects to MongoDB using a cached connection if available.
 * This prevents creating multiple connections during Next.js hot reloads.
 * Strictly connects to the URI defined in process.env.MONGODB_URI or process.env.DATABASE_URL.
 */
export async function connectToDatabase() {
  const uri = (process.env.MONGODB_URI || process.env.DATABASE_URL || "").trim();
  if (!uri) {
    if (process.env.NODE_ENV === "production" || process.env.NODE_ENV === "test") {
      logger.warn("MONGODB_URI is not defined. Skipping DB connection for static build phase.");
      return null;
    }
    throw new Error("Please define the MONGODB_URI environment variable inside .env");
  }

  // Only apply public DNS servers for mongodb+srv:// if in local development, NEVER in serverless
  if (!isServerless && uri.startsWith("mongodb+srv://")) {
    try {
      dns.setServers(["8.8.8.8", "1.1.1.1", "8.8.4.4"]);
    } catch {
      // Ignore if restricted
    }
  }

  if (cached.conn && mongoose.connection.readyState === 1) {
    return cached.conn;
  }

  // If a previously established connection is no longer open (disconnected, reconnecting, or closing),
  // clear the stale handle and resolved promise so Mongoose reconnects cleanly.
  if (cached.conn && mongoose.connection.readyState !== 1) {
    cached.conn = null;
    cached.promise = null;
  }

  if (!cached.promise) {
    const opts: mongoose.ConnectOptions = {
      bufferCommands: false,
      maxPoolSize: 20,
      minPoolSize: 2,
      maxIdleTimeMS: 120000,
      heartbeatFrequencyMS: 10000,
      serverSelectionTimeoutMS: 10000,
      socketTimeoutMS: 45000,
      ...(process.env.NODE_ENV !== "test" ? { monitorCommands: true } : {}),
    };

    if (!cached.listenersBound) {
      cached.listenersBound = true;
      mongoose.connection.on("disconnected", () => {
        resetDatabaseConnectionCache();
      });
      mongoose.connection.on("error", () => {
        resetDatabaseConnectionCache();
      });
    }

    logger.info("Connecting to MongoDB...");
    cached.promise = mongoose.connect(uri, opts).then((mongooseInstance) => {
      logger.info("Successfully connected to MongoDB");

      // Attach lightweight MongoDB slow-query monitor (>= 200ms) once per connection
      if (process.env.NODE_ENV !== "test" && !cached.commandListenersBound) {
        try {
          const client = mongooseInstance.connection.getClient();
          const inflightCmds = new Map<number, { collection: string; operation: string }>();
          const IGNORED_CMDS = new Set(["ping", "hello", "ismaster", "isMaster", "saslStart", "saslContinue", "endSessions"]);

          client.on("commandStarted", (ev: any) => {
            if (!ev || IGNORED_CMDS.has(ev.commandName)) return;
            const colVal = ev.command?.[ev.commandName];
            const collection = typeof colVal === "string" ? colVal : "db";
            if (inflightCmds.size > 500) inflightCmds.clear();
            inflightCmds.set(ev.requestId, { collection, operation: ev.commandName });
          });

          client.on("commandSucceeded", (ev: any) => {
            const meta = inflightCmds.get(ev.requestId);
            if (!meta) return;
            inflightCmds.delete(ev.requestId);
            const durationMs = Number(ev.duration || 0);
            runtimeMetrics.recordDbCommand(meta.collection, meta.operation, durationMs);
            if (durationMs >= 200) {
              runtimeMetrics.recordSlowDbQuery(meta.collection, meta.operation, durationMs);
              if (durationMs >= 500) {
                logger.warn(
                  {
                    event: "db.slow_query",
                    collection: meta.collection,
                    operation: meta.operation,
                    durationMs: Math.round(durationMs),
                  },
                  `Slow MongoDB query: ${meta.collection}.${meta.operation} (${Math.round(durationMs)}ms)`
                );
              }
            }
          });

          client.on("commandFailed", (ev: any) => {
            const meta = inflightCmds.get(ev.requestId);
            if (!meta) return;
            inflightCmds.delete(ev.requestId);
            const durationMs = Number(ev.duration || 0);
            if (durationMs >= 200) {
              runtimeMetrics.recordSlowDbQuery(meta.collection, `${meta.operation}_failed`, durationMs);
            }
          });

          cached.commandListenersBound = true;
        } catch {
          // Non-critical; ignore if driver client events unavailable
        }
      }

      // Initialize Cron Jobs asynchronously so the first HTTP request is never blocked.
      // BullMQ workers run in the dedicated `s4r-worker` PM2 process (src/worker.ts).
      // Only start inline workers inside the API process if RUN_INLINE_WORKERS=true.
      if (process.env.NODE_ENV !== "test" && !isServerless && !cached.workersInitialized) {
        cached.workersInitialized = true;
        setImmediate(async () => {
          try {
            const { initCronJobs } = await import("../cron/order.cron");
            if (process.env.RUN_INLINE_WORKERS === "true") {
              await import("../queue/email.worker");
              await import("../queue/migration.worker");
              logger.info("Inline BullMQ workers enabled via RUN_INLINE_WORKERS=true.");
            }
            initCronJobs();
            logger.info("Cron Jobs successfully initialized (BullMQ workers delegated to s4r-worker).");
          } catch (workerErr) {
            cached.workersInitialized = false;
            logger.error(workerErr, "Failed to initialize background cron jobs");
          }
        });
      }

      return mongooseInstance;
    });
  }

  try {
    cached.conn = await cached.promise;
    if ((mongoose.connection.readyState as number) !== 1) {
      throw new Error(`MongoDB connection is not ready (readyState=${mongoose.connection.readyState})`);
    }
  } catch (e: any) {
    cached.conn = null;
    cached.promise = null;
    logger.error(e, "Error connecting to MongoDB");
    throw e;
  }

  return cached.conn;
}
