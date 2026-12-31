import { NextRequest } from "next/server";
import { connectToDatabase } from "../database/connection";
import { logger } from "../utils/logger";
import { consumeDirtyCacheTargets, withRedisLock } from "./redis";
import { HomepageService } from "../../modules/homepage/homepage.service";
import { CategoryService } from "../../modules/category/category.service";
import { BrandService } from "../../modules/brand/brand.service";
import { SettingRepository } from "../../modules/settings/setting.repository";
import { ProductService } from "../../modules/product/product.service";
import { ProductValidator } from "../../modules/product/product.validator";
import { ProductModel } from "../../modules/product/product.model";

const STARTUP_DELAY_MS = 15_000;
const FULL_WARM_INTERVAL_MS = 10 * 60_000;
const DIRTY_CHECK_INTERVAL_MS = 15_000;
const WARM_CONCURRENCY = 2;
const WARM_ITEM_DELAY_MS = 150;
const TOP_PRODUCT_LIMIT = 50;
const FULL_WARM_LOCK_TTL_MS = 120_000;

let isWarming = false;
let startupTimer: ReturnType<typeof setTimeout> | null = null;
let fullWarmTimer: ReturnType<typeof setInterval> | null = null;
let dirtyWarmTimer: ReturnType<typeof setInterval> | null = null;

function isCacheWarmerDisabled(): boolean {
  return process.env.DISABLE_CACHE_WARMER === "true";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runRateLimited<T>(
  items: T[],
  concurrency: number,
  delayMs: number,
  worker: (item: T) => Promise<void>
): Promise<{ succeeded: number; failed: number }> {
  let index = 0;
  let succeeded = 0;
  let failed = 0;

  const runners = Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, async () => {
    while (index < items.length) {
      const current = index++;
      const item = items[current];
      try {
        await worker(item);
        succeeded += 1;
      } catch (err: any) {
        failed += 1;
        logger.debug(
          { event: "cache.warm_item_failed", error: err?.message },
          `[cache.warm_item_failed] ${err?.message || "unknown error"}`
        );
      }
      if (delayMs > 0 && index < items.length) {
        await sleep(delayMs);
      }
    }
  });

  await Promise.all(runners);
  return { succeeded, failed };
}

async function warmDefaultProductListings(): Promise<void> {
  const queries = [
    "page=1&limit=12",
    "page=2&limit=12",
    "page=1&limit=20",
    "page=2&limit=20",
    "page=1&limit=50",
  ];

  await runRateLimited(queries, WARM_CONCURRENCY, WARM_ITEM_DELAY_MS, async (qs) => {
    const req = new NextRequest(`http://localhost/api/v1/products?${qs}`);
    const { filters, page, limit, sort, seoPrioritySlug } = ProductValidator.validateListQuery(req);
    await ProductService.getProducts(filters, page, limit, sort, {
      bypassCache: false,
      seoPrioritySlug,
    });
  });
}

async function warmGlobalTarget(target: string): Promise<void> {
  switch (target) {
    case "homepage":
      await HomepageService.getPublicConfig();
      return;
    case "categories":
      await CategoryService.getCategoryTree("nav");
      await sleep(WARM_ITEM_DELAY_MS);
      await CategoryService.getCategoryTree();
      return;
    case "brands":
      await BrandService.getNavBrands(false);
      await sleep(WARM_ITEM_DELAY_MS);
      await BrandService.getAllBrands(false);
      return;
    case "settings":
      await SettingRepository.getSettings();
      return;
    case "listings":
      await warmDefaultProductListings();
      return;
    default:
      return;
  }
}

/**
 * Warms homepage, categories, brands, settings, canonical listing pages, and top 50 published products.
 * Non-overlapping (in-process guard + distributed Redis lock) and rate-limited.
 */
export async function runFullCacheWarm(): Promise<void> {
  if (isCacheWarmerDisabled()) return;
  if (isWarming) {
    logger.debug({ event: "cache.warm_skipped_overlap" }, "[cache.warm] Skipping full warm (already running)");
    return;
  }

  isWarming = true;
  const startedAt = Date.now();
  try {
    const lockResult = await withRedisLock(
      "cache_warmer:full",
      async () => {
        await connectToDatabase();

        const globalTargets = ["homepage", "categories", "brands", "settings", "listings"];
        const globalStats = await runRateLimited(
          globalTargets,
          1,
          WARM_ITEM_DELAY_MS,
          async (target) => {
            await warmGlobalTarget(target);
          }
        );

        const topProducts = await ProductModel.find({
          status: { $nin: ["draft", "archived"] },
          visibility: { $nin: ["1", "Not Visible Individually"] },
        })
          .sort({ salesCount: -1, isFeatured: -1, createdAt: -1 })
          .limit(TOP_PRODUCT_LIMIT)
          .select("slug")
          .lean()
          .exec();

        const slugs = (topProducts || [])
          .map((doc: any) => (typeof doc?.slug === "string" ? doc.slug.trim() : ""))
          .filter(Boolean);

        const productStats = await runRateLimited(
          slugs,
          WARM_CONCURRENCY,
          WARM_ITEM_DELAY_MS,
          async (slug) => {
            await ProductService.getProductBySlug(slug);
          }
        );

        logger.info(
          {
            event: "cache.warm_complete",
            mode: "full",
            durationMs: Date.now() - startedAt,
            globalSucceeded: globalStats.succeeded,
            globalFailed: globalStats.failed,
            productsSucceeded: productStats.succeeded,
            productsFailed: productStats.failed,
          },
          `[cache.warm_complete] full warm finished in ${Date.now() - startedAt}ms (${productStats.succeeded}/${slugs.length} products)`
        );
      },
      { ttlMs: FULL_WARM_LOCK_TTL_MS }
    );

    if (!lockResult.acquired) {
      logger.debug({ event: "cache.warm_skipped_locked" }, "[cache.warm] Another worker holds full warm lock");
    }
  } catch (err: any) {
    logger.warn(
      { event: "cache.warm_failed", mode: "full", error: err?.message },
      `[cache.warm_failed] ${err?.message || "unknown error"}`
    );
  } finally {
    isWarming = false;
  }
}

/**
 * Re-warms only global targets and product slugs flagged dirty by admin mutations.
 * Naturally coalesces bulk updates / CSV imports into one debounced pass.
 */
export async function processDirtyCacheRewarm(): Promise<void> {
  if (isCacheWarmerDisabled()) return;
  if (isWarming) return;

  const { globalTargets, productSlugs } = await consumeDirtyCacheTargets();
  if (globalTargets.length === 0 && productSlugs.length === 0) {
    return;
  }

  isWarming = true;
  const startedAt = Date.now();
  try {
    await connectToDatabase();

    const uniqueGlobals = Array.from(new Set(globalTargets));
    const uniqueSlugs = Array.from(
      new Set(productSlugs.map((s) => s.trim()).filter(Boolean))
    ).slice(0, TOP_PRODUCT_LIMIT);

    const globalStats = await runRateLimited(
      uniqueGlobals,
      1,
      WARM_ITEM_DELAY_MS,
      async (target) => {
        await warmGlobalTarget(target);
      }
    );

    const productStats = await runRateLimited(
      uniqueSlugs,
      WARM_CONCURRENCY,
      WARM_ITEM_DELAY_MS,
      async (slug) => {
        await ProductService.getProductBySlug(slug);
      }
    );

    logger.info(
      {
        event: "cache.warm_complete",
        mode: "dirty",
        durationMs: Date.now() - startedAt,
        globalTargets: uniqueGlobals,
        globalFailed: globalStats.failed,
        slugsWarmed: productStats.succeeded,
        slugsFailed: productStats.failed,
      },
      `[cache.warm_complete] dirty rewarm finished in ${Date.now() - startedAt}ms`
    );
  } catch (err: any) {
    logger.warn(
      { event: "cache.warm_failed", mode: "dirty", error: err?.message },
      `[cache.warm_failed] dirty rewarm failed: ${err?.message || "unknown error"}`
    );
  } finally {
    isWarming = false;
  }
}

export function startCacheWarmer(): void {
  if (isCacheWarmerDisabled()) {
    logger.info("[CacheWarmer] Disabled via DISABLE_CACHE_WARMER=true");
    return;
  }
  if (startupTimer || fullWarmTimer || dirtyWarmTimer) {
    return;
  }

  logger.info(
    `[CacheWarmer] Started (startup delay ${STARTUP_DELAY_MS}ms, full warm ${FULL_WARM_INTERVAL_MS / 60_000}m, dirty poll ${DIRTY_CHECK_INTERVAL_MS / 1000}s)`
  );

  startupTimer = setTimeout(() => {
    startupTimer = null;
    void runFullCacheWarm();
  }, STARTUP_DELAY_MS);
  if (typeof startupTimer.unref === "function") startupTimer.unref();

  fullWarmTimer = setInterval(() => {
    void runFullCacheWarm();
  }, FULL_WARM_INTERVAL_MS);
  if (typeof fullWarmTimer.unref === "function") fullWarmTimer.unref();

  dirtyWarmTimer = setInterval(() => {
    void processDirtyCacheRewarm();
  }, DIRTY_CHECK_INTERVAL_MS);
  if (typeof dirtyWarmTimer.unref === "function") dirtyWarmTimer.unref();
}

export function stopCacheWarmer(): void {
  if (startupTimer) {
    clearTimeout(startupTimer);
    startupTimer = null;
  }
  if (fullWarmTimer) {
    clearInterval(fullWarmTimer);
    fullWarmTimer = null;
  }
  if (dirtyWarmTimer) {
    clearInterval(dirtyWarmTimer);
    dirtyWarmTimer = null;
  }
}
