import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("../../../core/database/connection", () => ({
  connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../../core/cron", () => ({
  runAbandonedOrderCleanup: vi.fn().mockResolvedValue(0),
  validateCronAuth: vi.fn(({ searchParams }: { searchParams?: URLSearchParams }) => {
    if (searchParams?.get("secret") !== "test-cron-secret") {
      const err: any = new Error("Unauthorized cron request");
      err.statusCode = 401;
      throw err;
    }
  }),
}));

import { ProductService } from "../product.service";
import { ProductRepository } from "../product.repository";
import { ProductModel } from "../product.model";
import { MetaConversionService } from "../../../core/services/MetaConversionService";
import { cronRouter } from "../../cron/cron.route";

describe("ProductService.processMetaOgScrapeBackfill & cron route", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("marks metaOgScrapedAt on success and applies 24h failure backoff on single invalid URL", async () => {
    const findSpy = vi
      .spyOn(ProductRepository, "findProductsPendingMetaScrape")
      .mockResolvedValue([
        { _id: "id-1", slug: "bad-url" },
        { _id: "id-2", slug: "good-jacket" },
      ]);
    const markSpy = vi
      .spyOn(ProductRepository, "markMetaOgScrapedAt")
      .mockResolvedValue(undefined);
    const markFailedSpy = vi
      .spyOn(ProductRepository, "markMetaOgScrapeFailedAt")
      .mockResolvedValue(undefined);
    const scrapeSpy = vi
      .spyOn(MetaConversionService, "requestUrlScrape")
      .mockResolvedValueOnce({ ok: false, skipped: true, reason: "invalid_or_non_public_url" })
      .mockResolvedValueOnce({ ok: true, status: 200, url: "https://www.store4riders.com/good-jacket" });

    const result = await ProductService.processMetaOgScrapeBackfill(99);

    expect(findSpy).toHaveBeenCalledWith(50, expect.any(Date), expect.any(Date));
    expect(scrapeSpy).toHaveBeenCalledTimes(2);
    expect(scrapeSpy).toHaveBeenNthCalledWith(1, "bad-url", { force: true });
    expect(scrapeSpy).toHaveBeenNthCalledWith(2, "good-jacket", { force: true });
    expect(markFailedSpy).toHaveBeenCalledTimes(1);
    expect(markFailedSpy).toHaveBeenCalledWith("id-1", expect.any(Date));
    expect(markSpy).toHaveBeenCalledTimes(1);
    expect(markSpy).toHaveBeenCalledWith("id-2", expect.any(Date));
    expect(result).toEqual({
      scanned: 2,
      scraped: 1,
      failed: 0,
      skipped: 1,
      stoppedReason: null,
    });
  });

  it("stops immediately when missing_token is returned without marking failure backoff", async () => {
    vi.spyOn(ProductRepository, "findProductsPendingMetaScrape").mockResolvedValue([
      { _id: "id-1", slug: "item-1" },
      { _id: "id-2", slug: "item-2" },
    ]);
    const markSpy = vi
      .spyOn(ProductRepository, "markMetaOgScrapedAt")
      .mockResolvedValue(undefined);
    const markFailedSpy = vi
      .spyOn(ProductRepository, "markMetaOgScrapeFailedAt")
      .mockResolvedValue(undefined);
    const scrapeSpy = vi
      .spyOn(MetaConversionService, "requestUrlScrape")
      .mockResolvedValue({ ok: false, skipped: true, reason: "missing_token" });

    const result = await ProductService.processMetaOgScrapeBackfill(10);

    expect(scrapeSpy).toHaveBeenCalledTimes(1);
    expect(markSpy).not.toHaveBeenCalled();
    expect(markFailedSpy).not.toHaveBeenCalled();
    expect(result).toEqual({
      scanned: 1,
      scraped: 0,
      failed: 0,
      skipped: 1,
      stoppedReason: "missing_token",
    });
  });

  it("stops immediately on authError without marking failed URL backoff", async () => {
    vi.spyOn(ProductRepository, "findProductsPendingMetaScrape").mockResolvedValue([
      { _id: "id-1", slug: "item-1" },
      { _id: "id-2", slug: "item-2" },
    ]);
    const markSpy = vi
      .spyOn(ProductRepository, "markMetaOgScrapedAt")
      .mockResolvedValue(undefined);
    const markFailedSpy = vi
      .spyOn(ProductRepository, "markMetaOgScrapeFailedAt")
      .mockResolvedValue(undefined);
    const scrapeSpy = vi
      .spyOn(MetaConversionService, "requestUrlScrape")
      .mockResolvedValue({ ok: false, authError: true, errorCode: 190, errorMessage: "Invalid token" });

    const result = await ProductService.processMetaOgScrapeBackfill(10);

    expect(scrapeSpy).toHaveBeenCalledTimes(1);
    expect(markSpy).not.toHaveBeenCalled();
    expect(markFailedSpy).not.toHaveBeenCalled();
    expect(result).toEqual({
      scanned: 1,
      scraped: 0,
      failed: 1,
      skipped: 0,
      stoppedReason: "auth_error",
    });
  });

  it("marks failure backoff for a single HTTP/network failure and continues to next item", async () => {
    vi.spyOn(ProductRepository, "findProductsPendingMetaScrape").mockResolvedValue([
      { _id: "id-bad", slug: "broken-item" },
      { _id: "id-ok", slug: "working-item" },
    ]);
    const markSpy = vi
      .spyOn(ProductRepository, "markMetaOgScrapedAt")
      .mockResolvedValue(undefined);
    const markFailedSpy = vi
      .spyOn(ProductRepository, "markMetaOgScrapeFailedAt")
      .mockResolvedValue(undefined);
    vi.spyOn(MetaConversionService, "requestUrlScrape")
      .mockResolvedValueOnce({ ok: false, status: 400, errorMessage: "Could not retrieve URL" })
      .mockResolvedValueOnce({ ok: true, status: 200 });

    const result = await ProductService.processMetaOgScrapeBackfill(10);

    expect(markFailedSpy).toHaveBeenCalledWith("id-bad", expect.any(Date));
    expect(markSpy).toHaveBeenCalledWith("id-ok", expect.any(Date));
    expect(result).toEqual({
      scanned: 2,
      scraped: 1,
      failed: 1,
      skipped: 0,
      stoppedReason: null,
    });
  });

  it("marks current URL when ok=true with rateLimited=true and stops before next product", async () => {
    vi.spyOn(ProductRepository, "findProductsPendingMetaScrape").mockResolvedValue([
      { _id: "id-1", slug: "item-1" },
      { _id: "id-2", slug: "item-2" },
    ]);
    const markSpy = vi
      .spyOn(ProductRepository, "markMetaOgScrapedAt")
      .mockResolvedValue(undefined);
    const markFailedSpy = vi
      .spyOn(ProductRepository, "markMetaOgScrapeFailedAt")
      .mockResolvedValue(undefined);
    const scrapeSpy = vi
      .spyOn(MetaConversionService, "requestUrlScrape")
      .mockResolvedValue({ ok: true, status: 200, rateLimited: true });

    const result = await ProductService.processMetaOgScrapeBackfill(10);

    expect(scrapeSpy).toHaveBeenCalledTimes(1);
    expect(markSpy).toHaveBeenCalledTimes(1);
    expect(markSpy).toHaveBeenCalledWith("id-1", expect.any(Date));
    expect(markFailedSpy).not.toHaveBeenCalled();
    expect(result).toEqual({
      scanned: 1,
      scraped: 1,
      failed: 0,
      skipped: 0,
      stoppedReason: "rate_limited",
    });
  });

  it("prevents overlapping backfill runs in the same process", async () => {
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    vi.spyOn(ProductRepository, "findProductsPendingMetaScrape").mockImplementation(async () => {
      await firstGate;
      return [];
    });

    const firstRun = ProductService.processMetaOgScrapeBackfill(5);
    const overlappingRun = await ProductService.processMetaOgScrapeBackfill(5);
    expect(overlappingRun).toEqual({
      scanned: 0,
      scraped: 0,
      failed: 0,
      skipped: 0,
      stoppedReason: "already_running",
    });

    releaseFirst();
    const firstResult = await firstRun;
    expect(firstResult.stoppedReason).toBeNull();
  });

  it("updates metaOgScrapedAt (clearing metaOgScrapeFailedAt) and failure timestamp with timestamps: false", async () => {
    const exec = vi.fn().mockResolvedValue({});
    const updateOneSpy = vi
      .spyOn(ProductModel, "updateOne")
      .mockReturnValue({ exec } as any);
    const now = new Date("2026-12-30T08:00:00.000Z");

    await ProductRepository.markMetaOgScrapedAt("prod-123", now);
    await ProductRepository.markMetaOgScrapeFailedAt("prod-456", now);

    expect(updateOneSpy).toHaveBeenNthCalledWith(
      1,
      { _id: "prod-123" },
      { $set: { metaOgScrapedAt: now, metaOgScrapeFailedAt: null } },
      { timestamps: false }
    );
    expect(updateOneSpy).toHaveBeenNthCalledWith(
      2,
      { _id: "prod-456" },
      { $set: { metaOgScrapeFailedAt: now } },
      { timestamps: false }
    );
    expect(exec).toHaveBeenCalledTimes(2);
  });

  it("cron route rejects unauthorized requests, validates limit, and invokes backfill", async () => {
    const backfillSpy = vi
      .spyOn(ProductService, "processMetaOgScrapeBackfill")
      .mockResolvedValue({
        scanned: 2,
        scraped: 2,
        failed: 0,
        skipped: 0,
        stoppedReason: null,
      });

    const unauthReq = new NextRequest(
      "https://www.store4riders.com/api/v1/cron/meta-scrape-products?secret=wrong"
    );
    const unauthRes = await cronRouter(unauthReq, ["meta-scrape-products"]);
    expect(unauthRes.status).toBe(401);
    expect(backfillSpy).not.toHaveBeenCalled();

    const invalidLimitReq = new NextRequest(
      "https://www.store4riders.com/api/v1/cron/meta-scrape-products?secret=test-cron-secret&limit=999"
    );
    const invalidLimitRes = await cronRouter(invalidLimitReq, ["meta-scrape-products"]);
    expect(invalidLimitRes.status).toBe(400);
    expect(backfillSpy).not.toHaveBeenCalled();

    const okReq = new NextRequest(
      "https://www.store4riders.com/api/v1/cron/meta-scrape-products?secret=test-cron-secret&limit=10"
    );
    const okRes = await cronRouter(okReq, ["meta-scrape-products"]);
    expect(okRes.status).toBe(200);
    expect(backfillSpy).toHaveBeenCalledWith(10);
    const json = await okRes.json();
    expect(json.success).toBe(true);
    expect(json.data).toEqual({
      scanned: 2,
      scraped: 2,
      failed: 0,
      skipped: 0,
      stoppedReason: null,
    });
  });
});
