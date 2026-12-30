import "dotenv/config";
import { emailWorker } from "./core/queue/email.worker";
import { migrationWorker } from "./core/queue/migration.worker";
import { snapmintWebhookWorker } from "./core/queue/snapmint-webhook.worker";
import { edgistifyWebhookWorker } from "./core/queue/edgistify-webhook.worker";
import { connectToDatabase } from "./core/database/connection";
import { NewsletterService } from "./modules/newsletter/newsletter.service";
import { ProductService } from "./modules/product/product.service";
import { logger } from "./core/utils/logger";

logger.info("Store4Riders BullMQ Workers starting...");
logger.info("Listening on queues: [emailQueue, migrationQueue, snapmintWebhookQueue, edgistifyWebhookQueue]");

// Poll due scheduled newsletter campaigns every 60 seconds
const newsletterScheduleTimer = setInterval(async () => {
  try {
    await connectToDatabase();
    await NewsletterService.processScheduledCampaigns();
  } catch (err: any) {
    logger.warn("[Worker] Scheduled newsletter check failed:", err?.message || err);
  }
}, 60_000);

// Pre-scrape published product URLs into Meta's Open Graph cache (25/hour, single PM2 worker instance)
const metaScrapeEnabled =
  process.env.NODE_ENV === "production" || process.env.ENABLE_META_SCRAPE_WORKER === "true";
const runMetaScrapeTick = async () => {
  try {
    await connectToDatabase();
    await ProductService.processMetaOgScrapeBackfill(25);
  } catch (err: any) {
    logger.warn("[Worker] Meta Open Graph scrape tick failed:", err?.message || err);
  }
};
const metaScrapeStartupTimer = metaScrapeEnabled
  ? setTimeout(() => {
      void runMetaScrapeTick();
    }, 2 * 60_000)
  : null;
const metaScrapeIntervalTimer = metaScrapeEnabled
  ? setInterval(() => {
      void runMetaScrapeTick();
    }, 60 * 60_000)
  : null;

const shutdown = async (signal: string) => {
  logger.info(`Received ${signal}. Gracefully closing BullMQ workers...`);
  clearInterval(newsletterScheduleTimer);
  if (metaScrapeStartupTimer) clearTimeout(metaScrapeStartupTimer);
  if (metaScrapeIntervalTimer) clearInterval(metaScrapeIntervalTimer);
  try {
    await Promise.allSettled([
      emailWorker.close(),
      migrationWorker.close(),
      snapmintWebhookWorker.close(),
      edgistifyWebhookWorker.close(),
    ]);
    logger.info("BullMQ workers shut down cleanly.");
  } catch (err) {
    logger.error("Error during worker shutdown", err);
  } finally {
    process.exit(0);
  }
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
