import { describe, it, expect, vi, beforeEach } from "vitest";
import { ProductService } from "../product.service";
import { ProductRepository } from "../product.repository";
import { ProductModel } from "../product.model";
import { clearProductCaches } from "../../../core/cache/redis";

describe("ProductService.getProducts pagination caching", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await clearProductCaches();
  });

  it("reuses cached totalCount across page changes for identical filters", async () => {
    const findAllSpy = vi
      .spyOn(ProductRepository, "findAll")
      .mockResolvedValue([{ _id: "prod-1", name: "Helmet" }] as any);
    const countSpy = vi.spyOn(ProductRepository, "count").mockResolvedValue(25);

    const filters = { status: { $nin: ["draft", "archived"] }, categorySlugs: { $in: ["helmets"] } };
    const sort = { isFeatured: -1 as const, createdAt: -1 as const, _id: -1 as const };

    const page1 = await ProductService.getProducts(filters, 1, 12, sort);
    expect(page1.totalCount).toBe(25);
    expect(countSpy).toHaveBeenCalledTimes(1);
    expect(findAllSpy).toHaveBeenCalledTimes(1);

    const page2 = await ProductService.getProducts(filters, 2, 12, sort);
    expect(page2.totalCount).toBe(25);
    expect(findAllSpy).toHaveBeenCalledTimes(2);
    expect(countSpy).toHaveBeenCalledTimes(1);
  });

  it("bypasses server cache cleanly for live admin searches after CSV imports or mutations", async () => {
    const findAllSpy = vi
      .spyOn(ProductRepository, "findAll")
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ _id: "prod-new", sku: "S4R-NEW-1", name: "New CSV Helmet" }] as any);
    const countSpy = vi
      .spyOn(ProductRepository, "count")
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(1);

    const adminFilter = { sku: /S4R-NEW-1/i };
    const sort = { isFeatured: -1 as const, createdAt: -1 as const, _id: -1 as const };

    const firstLookup = await ProductService.getProducts(adminFilter, 1, 20, sort, { bypassCache: true });
    expect(firstLookup.totalCount).toBe(0);

    const secondLookup = await ProductService.getProducts(adminFilter, 1, 20, sort, { bypassCache: true });
    expect(secondLookup.totalCount).toBe(1);
    expect(secondLookup.items[0].sku).toBe("S4R-NEW-1");
    expect(findAllSpy).toHaveBeenCalledTimes(2);
    expect(countSpy).toHaveBeenCalledTimes(2);
  });

  it("uses two-phase _id lookup for deep skip pages and preserves sort order", async () => {
    const idChain = {
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([{ _id: "id-2" }, { _id: "id-1" }]),
    };
    const docsChain = {
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([
        { _id: "id-1", name: "First by $in, Second by sort" },
        { _id: "id-2", name: "Second by $in, First by sort" },
      ]),
    };
    const findSpy = vi
      .spyOn(ProductModel, "find")
      .mockReturnValueOnce(idChain as any)
      .mockReturnValueOnce(docsChain as any);

    const results = await ProductRepository.findAll({ status: "published" }, 948, 12, { createdAt: -1, _id: -1 });

    expect(findSpy).toHaveBeenCalledTimes(2);
    expect(idChain.select).toHaveBeenCalledWith("_id");
    expect(idChain.skip).toHaveBeenCalledWith(948);
    expect(idChain.limit).toHaveBeenCalledWith(12);
    expect(results.map((r: any) => r._id)).toEqual(["id-2", "id-1"]);
  });

  it("sorts price-asc and price-desc via effective payable price aggregation and casts ObjectId strings in $match (BR-005 / BUG-002)", async () => {
    const aggExec = vi.fn().mockResolvedValue([{ _id: "prod-sale" }, { _id: "prod-mrp" }]);
    const aggregateSpy = vi
      .spyOn(ProductModel, "aggregate")
      .mockReturnValue({ exec: aggExec } as any);

    const docsChain = {
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([
        { _id: "prod-mrp", name: "MRP 1949 Helmet", basePrice: 1949 },
        { _id: "prod-sale", name: "MRP 1949 Sale 1559 Helmet", basePrice: 1949, specialPrice: 1559 },
      ]),
    };
    const findSpy = vi.spyOn(ProductModel, "find").mockReturnValue(docsChain as any);

    const excludedHex = "674000000000000000000001";
    const ascResults = await ProductRepository.findAll(
      { status: { $nin: ["draft", "archived"] }, $and: [{ _id: { $nin: [excludedHex] } }] },
      0,
      12,
      { basePrice: 1, _id: -1 }
    );

    expect(aggregateSpy).toHaveBeenCalledTimes(1);
    const ascPipeline = aggregateSpy.mock.calls[0][0] as any[];
    expect(ascPipeline[0].$match.$and[0]._id.$nin[0]).not.toBe(excludedHex);
    expect(String(ascPipeline[0].$match.$and[0]._id.$nin[0])).toBe(excludedHex);

    const sortStage = ascPipeline.find((st) => st.$sort);
    expect(sortStage.$sort).toEqual({ __isZeroPrice: 1, __effectiveSortPrice: 1, _id: -1 });
    expect(findSpy).toHaveBeenCalledTimes(1);
    expect(ascResults.map((r: any) => r._id)).toEqual(["prod-sale", "prod-mrp"]);

    aggregateSpy.mockClear();
    aggExec.mockResolvedValueOnce([{ _id: "prod-mrp" }, { _id: "prod-sale" }]);
    await ProductRepository.findAll(
      { status: { $nin: ["draft", "archived"] } },
      12,
      12,
      { basePrice: -1, _id: -1 }
    );
    const descPipeline = aggregateSpy.mock.calls[0][0] as any[];
    expect(descPipeline.find((st) => st.$sort).$sort).toEqual({ __effectiveSortPrice: -1, _id: -1 });
    expect(descPipeline.find((st) => st.$skip)).toEqual({ $skip: 12 });
    expect(descPipeline.find((st) => st.$limit)).toEqual({ $limit: 12 });
  });
});
