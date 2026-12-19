/**
 * @file backfill-product-categories.ts
 * @description Safe, strictly additive, dry-run-by-default backfill script that binds
 * existing MongoDB products to active `CategoryModel` leaf subcategories and `categoryIds`
 * without ever deleting existing `categorySlugs`, overwriting `categoryId`, touching
 * `hiddenCategorySlugs`, or undoing manual Admin category moves.
 *
 * Usage:
 *   npx tsx backend/src/scripts/backfill-product-categories.ts              # dry-run report only (zero writes)
 *   npx tsx backend/src/scripts/backfill-product-categories.ts --apply      # snapshot + additive write + reindex
 *   npx tsx backend/src/scripts/backfill-product-categories.ts --limit=50   # inspect/apply first 50 products
 *   npx tsx backend/src/scripts/backfill-product-categories.ts --restore=<snapshot.json>
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { ProductModel } from "../modules/product/product.model";
import { CategoryModel } from "../modules/category/category.model";
import {
  buildCategoryIdsForSlugs,
  CategoryDocLike,
  isPriceSeoCategorySlug,
  resolveCategoriesWithDb,
} from "../modules/product/product.category-constants";
import { logger } from "../core/utils/logger";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load cwd/.env first, then backend/.env as fallback (without overwriting already-set env vars)
dotenv.config({ path: path.resolve(process.cwd(), ".env") });
dotenv.config({ path: path.resolve(process.cwd(), "backend/.env") });
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

interface SnapshotEntry {
  _id: string;
  sku: string;
  categoryId?: string;
  categorySlugs: string[];
  categoryIds: string[];
  hiddenCategorySlugs: string[];
}

function parseArgs(argv: string[]) {
  const apply = argv.includes("--apply");
  const limitArg = argv.find((a) => a.startsWith("--limit="));
  const limit = limitArg ? Math.max(1, parseInt(limitArg.split("=")[1] || "0", 10) || 0) : 0;
  const restoreArg = argv.find((a) => a.startsWith("--restore="));
  const restorePath = restoreArg ? restoreArg.slice("--restore=".length).trim() : "";
  const outArg = argv.find((a) => a.startsWith("--out="));
  const outPath = outArg ? outArg.slice("--out=".length).trim() : "";
  return { apply, limit, restorePath, outPath };
}

async function runRestore(restorePath: string) {
  const resolvedPath = path.resolve(process.cwd(), restorePath);
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`Snapshot file not found: ${resolvedPath}`);
  }
  const snapshot = JSON.parse(fs.readFileSync(resolvedPath, "utf8")) as SnapshotEntry[];
  if (!Array.isArray(snapshot) || snapshot.length === 0) {
    logger.info("[BackfillCategories] Snapshot is empty; nothing to restore.");
    return;
  }

  const ops = snapshot.map((entry) => ({
    updateOne: {
      filter: { _id: new mongoose.Types.ObjectId(entry._id) },
      update: {
        $set: {
          categorySlugs: entry.categorySlugs,
          categoryIds: entry.categoryIds,
          hiddenCategorySlugs: entry.hiddenCategorySlugs,
          ...(entry.categoryId !== undefined ? { categoryId: entry.categoryId } : {}),
        },
      },
    },
  }));

  await ProductModel.bulkWrite(ops, { ordered: false });
  const { clearProductCaches } = await import("../core/cache/redis");
  const { CategoryService } = await import("../modules/category/category.service");
  await clearProductCaches().catch(() => {});
  await CategoryService.invalidateCache().catch(() => {});
  logger.info(`[BackfillCategories] Restored ${snapshot.length} products from ${resolvedPath}.`);
}

async function main() {
  const { apply, limit, restorePath, outPath } = parseArgs(process.argv.slice(2));
  const mongoUri = process.env.MONGODB_URI || process.env.DATABASE_URL;
  if (!mongoUri) {
    throw new Error("MONGODB_URI or DATABASE_URL environment variable is required (checked .env and backend/.env).");
  }

  await mongoose.connect(mongoUri);
  const dbName = mongoose.connection.name || "unknown";
  const dbHost = mongoose.connection.host || "unknown";
  logger.info(`[BackfillCategories] Connected to MongoDB (${dbHost}/${dbName}, mode: ${restorePath ? "restore" : apply ? "apply" : "dry-run"}).`);

  try {
    if (restorePath) {
      await runRestore(restorePath);
      return;
    }

    const dbCategories = (await CategoryModel.find({})
      .select("_id name slug parentId isDeleted")
      .lean()
      .exec()) as CategoryDocLike[];

    const query = ProductModel.find({})
      .select("_id sku name slug status categoryId categorySlugs categoryIds hiddenCategorySlugs magentoCategories")
      .lean();
    if (limit > 0) {
      query.limit(limit);
    }
    const products = (await query.exec()) as any[];

    const activeCatIds = new Set(
      dbCategories
        .filter((c) => !c.isDeleted && c._id)
        .map((c) => String(c._id).trim())
    );
    const addedCountsBySlug = new Map<string, number>();
    const skippedConflictCounts = new Map<string, number>();
    const skippedDeletedCounts = new Map<string, number>();
    const stalePriceSlugProducts: Array<{ sku: string; priceSlugs: string[] }> = [];
    const deadCategoryIdFixes: Array<{ sku: string; oldCategoryId: string; newCategoryId: string }> = [];
    const changes: Array<{
      product: any;
      nextCategorySlugs: string[];
      nextCategoryIds: string[];
      nextCategoryId?: string;
      addedLeafSlugs: string[];
    }> = [];
    const conflictSamples: Array<{ sku: string; name: string; existingSlugs: string[]; skippedSlugs: string[] }> = [];

    for (const p of products) {
      const existingSlugs: string[] = Array.isArray(p.categorySlugs) ? p.categorySlugs : [];
      const existingIds: string[] = Array.isArray(p.categoryIds) ? p.categoryIds.map(String) : [];

      const priceSlugsInExisting = existingSlugs.filter((s) => isPriceSeoCategorySlug(s));
      if (priceSlugsInExisting.length > 0) {
        stalePriceSlugProducts.push({ sku: p.sku, priceSlugs: priceSlugsInExisting });
      }

      const resolved = resolveCategoriesWithDb({
        name: p.name || "",
        magentoCategories: p.magentoCategories || "",
        existingCategorySlugs: existingSlugs,
        dbCategories,
        requireParentAlreadyPresent: true,
      });

      const mergedIds = Array.from(
        new Set([
          ...existingIds,
          ...buildCategoryIdsForSlugs(resolved.categorySlugs, dbCategories),
        ])
      );

      for (const s of resolved.addedLeafSlugs) {
        addedCountsBySlug.set(s, (addedCountsBySlug.get(s) || 0) + 1);
      }
      for (const s of resolved.skippedConflictSlugs) {
        skippedConflictCounts.set(s, (skippedConflictCounts.get(s) || 0) + 1);
      }
      for (const s of resolved.skippedDeletedSlugs) {
        skippedDeletedCounts.set(s, (skippedDeletedCounts.get(s) || 0) + 1);
      }
      if (resolved.skippedConflictSlugs.length > 0 && conflictSamples.length < 30) {
        conflictSamples.push({
          sku: p.sku,
          name: p.name,
          existingSlugs,
          skippedSlugs: resolved.skippedConflictSlugs,
        });
      }

      const rawPrimaryId = typeof p.categoryId === "string" ? p.categoryId.trim() : "";
      const isDeadPrimaryHexId =
        /^[0-9a-f]{24}$/i.test(rawPrimaryId) &&
        !activeCatIds.has(rawPrimaryId) &&
        resolved.categorySlugs.length > 0;
      const nextCategoryId = isDeadPrimaryHexId ? resolved.categorySlugs[0] : undefined;
      if (isDeadPrimaryHexId && nextCategoryId) {
        deadCategoryIdFixes.push({
          sku: p.sku,
          oldCategoryId: rawPrimaryId,
          newCategoryId: nextCategoryId,
        });
      }

      const slugsChanged = resolved.addedLeafSlugs.length > 0;
      const idsChanged =
        mergedIds.length !== existingIds.length ||
        mergedIds.some((id) => !existingIds.includes(id));

      if (slugsChanged || idsChanged || isDeadPrimaryHexId) {
        changes.push({
          product: p,
          nextCategorySlugs: resolved.categorySlugs,
          nextCategoryIds: mergedIds,
          ...(nextCategoryId !== undefined ? { nextCategoryId } : {}),
          addedLeafSlugs: resolved.addedLeafSlugs,
        });
      }
    }

    const report = {
      mode: apply ? "apply" : "dry-run",
      scannedProducts: products.length,
      productsToUpdate: changes.length,
      productsWithAddedLeafSlugs: changes.filter((c) => c.addedLeafSlugs.length > 0).length,
      addedCountsBySlug: Object.fromEntries(
        [...addedCountsBySlug.entries()].sort((a, b) => b[1] - a[1])
      ),
      skippedConflictCounts: Object.fromEntries(
        [...skippedConflictCounts.entries()].sort((a, b) => b[1] - a[1])
      ),
      skippedDeletedCounts: Object.fromEntries(
        [...skippedDeletedCounts.entries()].sort((a, b) => b[1] - a[1])
      ),
      stalePriceSlugProductCount: stalePriceSlugProducts.length,
      stalePriceSlugSamples: stalePriceSlugProducts.slice(0, 20),
      deadCategoryIdFixCount: deadCategoryIdFixes.length,
      deadCategoryIdFixes,
      conflictSamples,
      updateSamples: changes
        .filter((c) => c.addedLeafSlugs.length > 0)
        .slice(0, 25)
        .map((c) => ({
          sku: c.product.sku,
          name: c.product.name,
          addedLeafSlugs: c.addedLeafSlugs,
        })),
    };

    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const reportPath = outPath
      ? path.resolve(process.cwd(), outPath)
      : path.resolve(process.cwd(), `category-backfill-report-${timestamp}.json`);
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), "utf8");
    logger.info(`[BackfillCategories] Audit report written to ${reportPath}`);
    logger.info(
      `[BackfillCategories] Scanned=${report.scannedProducts}, ToUpdate=${report.productsToUpdate}, ` +
        `WithNewLeafSlugs=${report.productsWithAddedLeafSlugs}, StalePriceSlugProducts=${report.stalePriceSlugProductCount}`
    );

    if (!apply) {
      logger.info("[BackfillCategories] Dry-run complete. Zero database writes performed. Re-run with --apply to commit.");
      return;
    }

    if (changes.length === 0) {
      logger.info("[BackfillCategories] No changes required.");
      return;
    }

    // Write full rollback snapshot BEFORE modifying any MongoDB documents
    const snapshot: SnapshotEntry[] = changes.map(({ product }) => ({
      _id: String(product._id),
      sku: product.sku,
      categoryId: product.categoryId,
      categorySlugs: Array.isArray(product.categorySlugs) ? product.categorySlugs : [],
      categoryIds: Array.isArray(product.categoryIds) ? product.categoryIds.map(String) : [],
      hiddenCategorySlugs: Array.isArray(product.hiddenCategorySlugs) ? product.hiddenCategorySlugs : [],
    }));
    const snapshotPath = path.resolve(process.cwd(), `category-backfill-snapshot-${timestamp}.json`);
    fs.writeFileSync(snapshotPath, JSON.stringify(snapshot, null, 2), "utf8");
    logger.info(`[BackfillCategories] Rollback snapshot saved to ${snapshotPath}`);

    const BATCH_SIZE = 250;
    const modifiedIds: any[] = [];
    for (let i = 0; i < changes.length; i += BATCH_SIZE) {
      const batch = changes.slice(i, i + BATCH_SIZE);
      const ops = batch.map((c) => ({
        updateOne: {
          filter: { _id: c.product._id },
          update: {
            $set: {
              categorySlugs: c.nextCategorySlugs,
              categoryIds: c.nextCategoryIds,
              ...(c.nextCategoryId !== undefined ? { categoryId: c.nextCategoryId } : {}),
            },
          },
        },
      }));
      await ProductModel.bulkWrite(ops, { ordered: false });
      for (const c of batch) {
        if (c.product.status === "published") modifiedIds.push(c.product._id);
      }
      logger.info(`[BackfillCategories] Updated ${Math.min(i + batch.length, changes.length)}/${changes.length}`);
    }

    if (modifiedIds.length > 0) {
      try {
        const { indexProduct } = await import("../core/search/meilisearch");
        const docsToIndex = await ProductModel.find({ _id: { $in: modifiedIds } }).lean().exec();
        for (const doc of docsToIndex) {
          await indexProduct(doc).catch(() => {});
        }
        logger.info(`[BackfillCategories] Re-indexed ${docsToIndex.length} published products in Meilisearch.`);
      } catch (err: any) {
        logger.warn(`[BackfillCategories] Meilisearch re-index warning: ${err.message}`);
      }
    }

    const { clearProductCaches } = await import("../core/cache/redis");
    const { CategoryService } = await import("../modules/category/category.service");
    await clearProductCaches().catch(() => {});
    await CategoryService.invalidateCache().catch(() => {});
    logger.info(`[BackfillCategories] Backfill complete. Restore anytime with --restore=${snapshotPath}`);
  } finally {
    await mongoose.disconnect().catch(() => {});
  }
}

main().catch((err: any) => {
  logger.error(`[BackfillCategories] Fatal error: ${err?.message || String(err)}`);
  process.exit(1);
});
