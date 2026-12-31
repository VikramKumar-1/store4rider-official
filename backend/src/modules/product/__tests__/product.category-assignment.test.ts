import { describe, it, expect, vi, beforeEach } from "vitest";

const {
  createMock,
  updateMock,
  findByIdMock,
  findBySlugMock,
  findBySkuMock,
  categoryFindMock,
  categoryFindOneMock,
} = vi.hoisted(() => ({
  createMock: vi.fn(),
  updateMock: vi.fn(),
  findByIdMock: vi.fn(),
  findBySlugMock: vi.fn(),
  findBySkuMock: vi.fn(),
  categoryFindMock: vi.fn(),
  categoryFindOneMock: vi.fn(),
}));

vi.mock("../product.repository", () => ({
  ProductRepository: {
    create: createMock,
    update: updateMock,
    findById: findByIdMock,
    findBySlug: findBySlugMock,
    findBySku: findBySkuMock,
  },
}));

vi.mock("../../category/category.model", () => ({
  CategoryModel: {
    find: categoryFindMock,
    findOne: categoryFindOneMock,
  },
}));

vi.mock("../../../core/search/meilisearch", () => ({
  indexProduct: vi.fn().mockResolvedValue(undefined),
  removeProductFromIndex: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../../core/cache/redis", () => ({
  getCache: vi.fn().mockResolvedValue(null),
  setCache: vi.fn().mockResolvedValue(undefined),
  deleteCache: vi.fn().mockResolvedValue(undefined),
  deleteCacheByPattern: vi.fn().mockResolvedValue(undefined),
  clearProductCaches: vi.fn().mockResolvedValue(undefined),
  getOrSetSWR: vi.fn(async (_key: string, fetcher: () => Promise<any>) => fetcher()),
  applyTtlJitter: vi.fn((seconds: number) => seconds),
  bumpCacheVersion: vi.fn().mockResolvedValue("1"),
  markCacheDirty: vi.fn().mockResolvedValue(undefined),
}));

import { ProductService } from "../product.service";
import { ProductValidator } from "../product.validator";
import { NextRequest } from "next/server";

const SMART_DISPLAY_ID = "6afff12e7b74138444ecf9b5";
const GADGETS_ID = "6af1852d8ce2a255f3ce79f7";

function makeExecChain(result: unknown) {
  return {
    select: () => ({
      lean: () => ({
        exec: vi.fn().mockResolvedValue(result),
      }),
    }),
    lean: () => ({
      exec: vi.fn().mockResolvedValue(result),
    }),
  };
}

describe("ProductService Strict Admin Category Assignment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findBySkuMock.mockResolvedValue(null);
    findBySlugMock.mockResolvedValue(null);
    vi.spyOn(ProductService, "checkSkuAvailability").mockResolvedValue({ available: true });
    vi.spyOn(ProductService, "checkSlugAvailability").mockResolvedValue({ available: true });
    createMock.mockImplementation(async (payload) => ({
      _id: "6b1111111111111111111111",
      ...payload,
    }));
    updateMock.mockImplementation(async (_id, payload) => ({
      _id,
      ...payload,
    }));
  });

  it("preserves exact admin category without guessing extra categories from product name or adding parent categories", async () => {
    categoryFindMock.mockReturnValue(
      makeExecChain([
        {
          _id: SMART_DISPLAY_ID,
          slug: "motorcycle-smart-display",
          parentId: GADGETS_ID,
        },
      ])
    );

    await ProductService.createProduct({
      name: "Chigee Handlebar Mount Kit Bluetooth Smart Display",
      sku: "CHIGEE-MOUNT-01",
      basePrice: 39999,
      categoryId: "motorcycle-smart-display",
      categorySlugs: ["motorcycle-smart-display"],
      description: "Motorcycle smart display",
      qty: 5,
      stockStatus: 1,
    });

    const savedPayload = createMock.mock.calls[0][0];
    expect(savedPayload.categorySlugs).toEqual(["motorcycle-smart-display"]);
    expect(savedPayload.categorySlugs).not.toContain("gadgets");
    expect(savedPayload.categorySlugs).not.toContain("bike-phone-holders");
    expect(savedPayload.categorySlugs).not.toContain("communicators");
    expect(savedPayload.categorySlugs).not.toContain("motorcycle-accessories-online");
  });

  it("resolves a raw category ObjectId to its own slug without adding parent categories", async () => {
    categoryFindMock.mockReturnValue(
      makeExecChain([
        {
          _id: SMART_DISPLAY_ID,
          slug: "motorcycle-smart-display",
          parentId: GADGETS_ID,
        },
      ])
    );

    const created = await ProductService.createProduct({
      name: "Carpuride W603B",
      sku: "CARP-W603B",
      basePrice: 29999,
      categoryId: SMART_DISPLAY_ID,
      categorySlugs: [SMART_DISPLAY_ID],
      description: "Motorcycle smart display",
      qty: 5,
      stockStatus: 1,
    });

    const savedPayload = createMock.mock.calls[0][0];
    expect(savedPayload.categorySlugs).toEqual(["motorcycle-smart-display"]);
    expect(savedPayload.categorySlugs).not.toContain("gadgets");
    expect(savedPayload.categorySlugs).not.toContain(SMART_DISPLAY_ID);
    expect(created.categoryId).toBe(SMART_DISPLAY_ID);
  });

  it("updates to exact admin-selected category without preserving stale old categories or re-adding magento tags", async () => {
    findByIdMock.mockResolvedValue({
      _id: "6b2222222222222222222222",
      name: "Beast T-Shirt",
      slug: "beast-t-shirt",
      sku: "AS-T-BEAS",
      magentoCategories: "Root Test 01/Gadgets/Action Cameras/Camera Accessories",
      categoryId: "old-cat",
      categorySlugs: ["action-cameras", "merchandise"],
    });
    categoryFindMock.mockReturnValue(
      makeExecChain([
        {
          _id: "6b3333333333333333333333",
          slug: "merchandise",
        },
      ])
    );

    await ProductService.updateProduct("6b2222222222222222222222", {
      categorySlugs: ["merchandise"],
    });

    const updatedPayload = updateMock.mock.calls[0][1];
    expect(updatedPayload.categorySlugs).toEqual(["merchandise"]);
    expect(updatedPayload.categorySlugs).not.toContain("action-cameras");
    expect(updatedPayload.categorySlugs).not.toContain("old-cat");
  });

  it("does not overwrite existing categories when updating only product name", async () => {
    findByIdMock.mockResolvedValue({
      _id: "6b2222222222222222222222",
      name: "Carpuride W603B",
      slug: "carpuride-w603b",
      sku: "CARP-W603B",
      categoryId: "motorcycle-smart-display",
      categorySlugs: ["motorcycle-smart-display"],
    });

    await ProductService.updateProduct("6b2222222222222222222222", {
      name: "Carpuride W603B Handlebar Mount Edition",
    });

    const updatedPayload = updateMock.mock.calls[0][1];
    expect(updatedPayload.categorySlugs).toBeUndefined();
  });

  it("keeps all 2-3 admin-selected categories intact on create and update", async () => {
    categoryFindMock.mockReturnValue(
      makeExecChain([
        { _id: SMART_DISPLAY_ID, slug: "motorcycle-smart-display" },
        { _id: GADGETS_ID, slug: "gadgets" },
      ])
    );

    const selected = ["motorcycle-smart-display", "gadgets", "touring-gear"];
    await ProductService.createProduct({
      name: "Multi-Category Smart Display",
      sku: "MULTI-CAT-01",
      basePrice: 15000,
      categoryId: "motorcycle-smart-display",
      categorySlugs: selected,
      description: "Multi category item",
      qty: 10,
      stockStatus: 1,
    });

    const savedPayload = createMock.mock.calls[0][0];
    expect(savedPayload.categorySlugs).toEqual(selected);
  });

  it("preserves legacy magentoCategories mapping when no explicit admin category is provided", async () => {
    categoryFindMock.mockReturnValue(
      makeExecChain([{ _id: "6af1852c8ce2a255f3ce79f3", slug: "rally-tower-navigation-tower" }])
    );

    await ProductService.createProduct({
      name: "K3G Adventure Tower",
      sku: "K3G-LEGACY-01",
      basePrice: 14999,
      magentoCategories: "Root Test 01/Motorcycle Accessories | Bike Accessories/Rally Tower \\/ Navigation Tower",
      description: "Legacy import item",
      qty: 5,
      stockStatus: 1,
    });

    const savedPayload = createMock.mock.calls[0][0];
    expect(savedPayload.categorySlugs).toContain("rally-tower");
    expect(savedPayload.categorySlugs).toContain("motorcycle-accessories-online");
  });
});

describe("ProductValidator Category Query Isolation & Rally Tower Alias", () => {
  const createMockReq = (url: string) =>
    ({
      nextUrl: new URL(url),
    }) as NextRequest;

  it("matches rally-tower-navigation-tower DB products when querying rally-tower", () => {
    const req = createMockReq("http://localhost/api/products?category=rally-tower");
    const result = ProductValidator.validateListQuery(req);
    const andConditions = (result.filters as any).$and;
    const catCond = andConditions.find(
      (cond: any) =>
        cond.$or &&
        cond.$or.some(
          (sub: any) =>
            sub.categorySlugs?.$in?.includes("rally-tower") &&
            sub.categorySlugs?.$in?.includes("rally-tower-navigation-tower")
        )
    );
    expect(catCond).toBeDefined();
  });

  it("does not cross-include motorcycle-smart-display or action-cameras under gadgets, or camera-accessories under action-cameras", () => {
    const gadgetsReq = createMockReq("http://localhost/api/products?category=gadgets");
    const gadgetsResult = ProductValidator.validateListQuery(gadgetsReq);
    const gadgetsCatCond = (gadgetsResult.filters as any).$and.find(
      (cond: any) => cond.$or && cond.$or.some((sub: any) => sub.categorySlugs?.$in)
    );
    const gadgetsSearchSlugs: string[] = gadgetsCatCond.$or[0].categorySlugs.$in;
    expect(gadgetsSearchSlugs).not.toContain("motorcycle-smart-display");
    expect(gadgetsSearchSlugs).not.toContain("action-cameras");
    expect(gadgetsSearchSlugs).not.toContain("camera-accessories");

    const actionCamReq = createMockReq("http://localhost/api/products?category=action-cameras");
    const actionCamResult = ProductValidator.validateListQuery(actionCamReq);
    const actionCamCatCond = (actionCamResult.filters as any).$and.find(
      (cond: any) => cond.$or && cond.$or.some((sub: any) => sub.categorySlugs?.$in)
    );
    const actionCamSearchSlugs: string[] = actionCamCatCond.$or[0].categorySlugs.$in;
    expect(actionCamSearchSlugs).toContain("action-cameras");
    expect(actionCamSearchSlugs).not.toContain("camera-accessories");
  });

  const extractGuardrailClauses = (andConditions: any[]): any[] => {
    const out: any[] = [];
    for (const c of andConditions) {
      if (c?.$or && c.$or.some((sub: any) => sub?.forcedCategorySlugs?.$in)) {
        for (const sub of c.$or) {
          if (sub?.forcedCategorySlugs?.$in) continue;
          if (Array.isArray(sub?.$and)) out.push(...sub.$and);
          else out.push(sub);
        }
      } else {
        out.push(c);
      }
    }
    return out;
  };

  it("excludes exhausts from performance-parts/spares, intercoms from bike-phone-holders, and T-shirts from action-cameras", () => {
    const perfReq = createMockReq("http://localhost/api/products?category=performance-parts");
    const perfAnd = extractGuardrailClauses((ProductValidator.validateListQuery(perfReq).filters as any).$and);
    const perfExcludes = perfAnd.filter((c: any) => c.name?.$not || c.magentoCategories?.$not);
    expect(perfExcludes.length).toBeGreaterThanOrEqual(2);
    expect(perfExcludes.some((c: any) => c.name?.$not?.test("Red Rooster Stellar Exhaust"))).toBe(true);
    expect(perfExcludes.some((c: any) => c.name?.$not?.test("FuelX Pro+"))).toBe(false);

    const holderReq = createMockReq("http://localhost/api/products?category=bike-phone-holders");
    const holderAnd = extractGuardrailClauses((ProductValidator.validateListQuery(holderReq).filters as any).$and);
    const holderExcludes = holderAnd.filter((c: any) => c.name?.$not || c.magentoCategories?.$not);
    expect(holderExcludes.some((c: any) => c.name?.$not?.test("BluArmor C50Pro Bluetooth Communicator"))).toBe(true);
    expect(holderExcludes.some((c: any) => c.name?.$not?.test("Beast T-Shirt"))).toBe(true);
    expect(holderExcludes.some((c: any) => c.name?.$not?.test("Bobogear Claw Grip Bike Mobile Holder"))).toBe(false);

    const camReq = createMockReq("http://localhost/api/products?category=action-cameras");
    const camAnd = extractGuardrailClauses((ProductValidator.validateListQuery(camReq).filters as any).$and);
    const camExcludes = camAnd.filter((c: any) => c.name?.$not || c.magentoCategories?.$not);
    expect(camExcludes.some((c: any) => c.name?.$not?.test("Beast T-Shirt"))).toBe(true);
    expect(camExcludes.some((c: any) => c.name?.$not?.test("Qubo Bike Cam Pro"))).toBe(false);
  });

  it("excludes communicators from motorcycle-accessories-online and bike-accessories while keeping mounts and phone holders", async () => {
    const { resolveCanonicalCategorySlugs } = await import("../product.category-constants");
    const commSlugs = resolveCanonicalCategorySlugs({
      name: "Sena 50S Mesh Bluetooth Intercom Communicator",
      magentoCategories: "Default Category/Motorcycle Accessories | Bike Accessories/Communicators",
    });
    expect(commSlugs).toContain("communicators");
    expect(commSlugs).toContain("bluetooth-intercoms");
    expect(commSlugs).not.toContain("motorcycle-accessories-online");
    expect(commSlugs).not.toContain("motorcycle-accessories-bike-accessories");
    expect(commSlugs).not.toContain("bike-accessories");

    for (const accSlug of ["motorcycle-accessories-online", "bike-accessories"]) {
      const accReq = createMockReq(`http://localhost/api/products?category=${accSlug}`);
      const accAnd = extractGuardrailClauses((ProductValidator.validateListQuery(accReq).filters as any).$and);
      const accExcludes = accAnd.filter((c: any) => c.name?.$not || c.magentoCategories?.$not);
      expect(accExcludes.some((c: any) => c.name?.$not?.test("BluArmor C50 Pro Bluetooth Communicator"))).toBe(true);
      expect(accExcludes.some((c: any) => c.name?.$not?.test("Parani M10 Intercom"))).toBe(true);
      expect(accExcludes.some((c: any) => c.magentoCategories?.$not?.test("Bike Accessories > Communicators"))).toBe(true);
      expect(accExcludes.some((c: any) => c.name?.$not?.test("Bobogear Claw Grip Bike Mobile Holder"))).toBe(false);
      expect(accExcludes.some((c: any) => c.name?.$not?.test("K&N YA-1518 Air Filter"))).toBe(false);
    }
  });

  it("keeps Scala Kneepads and standalone knee protectors out of riding-pants while keeping D3O riding jeans in riding-pants", async () => {
    const { resolveCanonicalCategorySlugs } = await import("../product.category-constants");

    const kneepadsSlugs = resolveCanonicalCategorySlugs({
      name: "Scala Kneepads",
      magentoCategories: "Root Test 01/Riding Gear/Riding Pants/Knee Guards for bikers ,Root Test 01/Riding Gear/Riding Pants/Premium Riding Pants",
    });
    expect(kneepadsSlugs).toContain("knee-guards-bikers");
    expect(kneepadsSlugs).not.toContain("riding-pants");

    const kneeProtectorSlugs = resolveCanonicalCategorySlugs({
      name: "RS Taichi Stealth CE Lv2 Knee Protector",
      magentoCategories: "Root Test 01/Riding Gear/Riding Pants,Root Test 01/Riding Gear/Riding Pants/Knee Guards for bikers",
    });
    expect(kneeProtectorSlugs).toContain("protectors-armour");
    expect(kneeProtectorSlugs).not.toContain("riding-pants");

    const jeansSlugs = resolveCanonicalCategorySlugs({
      name: "Rynox Downtown Pro Motorcycle Jeans with D3O Protectors",
      magentoCategories: "Root Test 01/Riding Gear,Root Test 01/Riding Gear/Riding Pants,Root Test 01/Riding Gear/Riding Pants/Riding Jeans",
    });
    expect(jeansSlugs).toContain("riding-pants");
    expect(jeansSlugs).toContain("motorcycle-riding-jeans");
  });

  it("blocks non-gear items from riding-gear while allowing touring-tagged products in touring-gear, saddlebags in luggage, and MX goggles in off-road-motocross", () => {
    const blockedProducts = [
      {
        name: "Cramster Colt Lite Saddlebags 54L",
        categoryId: "saddle-bags-bikes",
        categorySlugs: ["motorcycle-bags-bike-luggage", "saddle-bags-bikes", "touring-gear"],
      },
      {
        name: "Cramster Stallion Saddlebags 60L",
        categoryId: "saddle-bags-bikes",
        categorySlugs: ["motorcycle-bags-bike-luggage", "saddle-bags-bikes", "touring-gear"],
      },
      {
        name: "Raida Compass Thigh Bag",
        categoryId: "thigh-bags",
        categorySlugs: ["motorcycle-bags-bike-luggage", "thigh-bags", "touring-gear"],
      },
      {
        name: "SHAD Left Side Case Terra 36 Black",
        categoryId: "saddle-bags-bikes",
        categorySlugs: ["saddle-bags-bikes", "touring-gear"],
      },
      {
        name: "BOBO BM4 Jaw-Grip Motorcycle Mobile Mount",
        categoryId: "bike-phone-holders",
        categorySlugs: ["bike-phone-holders", "touring-gear"],
      },
      {
        name: "Raida SeasonPro Bike Rain Cover",
        categoryId: "bike-covers",
        categorySlugs: ["bike-covers", "monsoon-gear-for-riders"],
      },
      {
        name: "BBG WOW 2 in 1 Seat",
        categoryId: "motorcycle-accessories-online",
        categorySlugs: ["motorcycle-accessories-online", "touring-gear"],
      },
      {
        name: "Raida TrailCraft Goggles",
        categoryId: "helmet-accessories",
        categorySlugs: [
          "helmet-accessories",
          "motorcycle-helmets",
          "off-road-motocross-riding-gear",
          "riding-gear",
        ],
      },
    ];

    const allowedGearProducts = [
      {
        name: "Rynox Tornado Pro 4 Touring Jacket",
        categoryId: "riding-jackets",
        categorySlugs: ["riding-jackets", "touring-gear", "riding-gear"],
      },
      {
        name: "Royal Enfield Wanderer Waterproof Riding Boots",
        categoryId: "motorcycle-riding-boots",
        categorySlugs: ["motorcycle-riding-boots", "touring-gear", "riding-gear"],
      },
      {
        name: "MotoTech Hurricane Rain Overtrousers",
        categoryId: "riding-pants",
        categorySlugs: ["riding-pants", "monsoon-gear-for-riders", "touring-gear"],
      },
      {
        name: "Waterproof Rain boot Cover for Daily Wear Shoes",
        categoryId: "monsoon-gear-for-riders",
        categorySlugs: ["motorcycle-riding-boots", "monsoon-gear-for-riders", "touring-gear"],
      },
    ];

    const matchesFilterDoc = (
      andConditions: any[],
      doc: { name: string; categoryId: string; categorySlugs: string[] }
    ) => {
      const catMatch = andConditions.find(
        (c) => c.$or && c.$or.some((sub: any) => sub.categorySlugs?.$in || sub.categoryId?.$in)
      );
      if (catMatch) {
        const matchedCat = catMatch.$or.some((sub: any) => {
          if (sub.categorySlugs?.$in) {
            return doc.categorySlugs.some((s) => sub.categorySlugs.$in.includes(s));
          }
          if (sub.categoryId?.$in) {
            return sub.categoryId.$in.includes(doc.categoryId);
          }
          return false;
        });
        if (!matchedCat) return false;
      }

      const guardrailClauses = extractGuardrailClauses(andConditions);
      const nameExcludes = guardrailClauses.filter((c) => c.name?.$not);
      const slugExcludes = guardrailClauses.filter((c) => c.categorySlugs?.$nin);
      const idExcludes = guardrailClauses.filter((c) => c.categoryId?.$nin);

      const blockedByName = nameExcludes.some((c) => c.name.$not.test(doc.name));
      const blockedBySlug = slugExcludes.some((c) =>
        doc.categorySlugs.some((s) => c.categorySlugs.$nin.includes(s))
      );
      const blockedById = idExcludes.some((c) => c.categoryId.$nin.includes(doc.categoryId));

      return !(blockedByName || blockedBySlug || blockedById);
    };

    // Parent /riding-gear stays strictly riding gear only
    const ridingGearReq = createMockReq("http://localhost/api/products?category=riding-gear");
    const ridingGearAnd = (ProductValidator.validateListQuery(ridingGearReq).filters as any).$and;
    for (const prod of blockedProducts) {
      expect(matchesFilterDoc(ridingGearAnd, prod)).toBe(false);
    }
    for (const gear of allowedGearProducts) {
      expect(matchesFilterDoc(ridingGearAnd, gear)).toBe(true);
    }

    // /riding-gear/touring-gear honors whatever Admin/DB explicitly tagged with touring-gear
    const touringReq = createMockReq("http://localhost/api/products?category=touring-gear");
    const touringAnd = (ProductValidator.validateListQuery(touringReq).filters as any).$and;
    expect(matchesFilterDoc(touringAnd, blockedProducts[0])).toBe(true); // Cramster Colt Lite Saddlebags 54L
    expect(matchesFilterDoc(touringAnd, blockedProducts[1])).toBe(true); // Cramster Stallion Saddlebags 60L
    expect(matchesFilterDoc(touringAnd, blockedProducts[2])).toBe(true); // Raida Compass Thigh Bag
    expect(matchesFilterDoc(touringAnd, blockedProducts[3])).toBe(true); // SHAD Left Side Case Terra 36 Black
    expect(matchesFilterDoc(touringAnd, blockedProducts[4])).toBe(true); // BOBO BM4 Jaw-Grip Motorcycle Mobile Mount
    expect(matchesFilterDoc(touringAnd, blockedProducts[6])).toBe(true); // BBG WOW 2 in 1 Seat
    expect(matchesFilterDoc(touringAnd, blockedProducts[5])).toBe(false); // Raida SeasonPro Bike Rain Cover (not tagged touring-gear)
    expect(matchesFilterDoc(touringAnd, blockedProducts[7])).toBe(false); // Raida TrailCraft Goggles (not tagged touring-gear)
    for (const gear of allowedGearProducts) {
      expect(matchesFilterDoc(touringAnd, gear)).toBe(true);
    }

    // /riding-gear/monsoon-gear-for-riders keeps bike covers blocked while allowing monsoon apparel
    const monsoonReq = createMockReq("http://localhost/api/products?category=monsoon-gear-for-riders");
    const monsoonAnd = (ProductValidator.validateListQuery(monsoonReq).filters as any).$and;
    expect(matchesFilterDoc(monsoonAnd, blockedProducts[5])).toBe(false); // Raida SeasonPro Bike Rain Cover
    expect(matchesFilterDoc(monsoonAnd, allowedGearProducts[2])).toBe(true); // MotoTech Hurricane Rain Overtrousers
    expect(matchesFilterDoc(monsoonAnd, allowedGearProducts[3])).toBe(true); // Waterproof Rain boot Cover

    // Saddlebags & Side Cases must still remain visible under Saddle Bags & Luggage categories
    for (const luggageSlug of ["saddle-bags-bikes", "motorcycle-bags-bike-luggage"]) {
      const req = createMockReq(`http://localhost/api/products?category=${luggageSlug}`);
      const andConditions = (ProductValidator.validateListQuery(req).filters as any).$and;

      expect(matchesFilterDoc(andConditions, blockedProducts[0])).toBe(true); // Cramster Colt Lite Saddlebags 54L
      expect(matchesFilterDoc(andConditions, blockedProducts[1])).toBe(true); // Cramster Stallion Saddlebags 60L
      expect(matchesFilterDoc(andConditions, blockedProducts[3])).toBe(true); // SHAD Left Side Case Terra 36 Black
    }

    // Dedicated MX goggles remain allowed on Off-Road / Motocross Riding Gear while helmets/luggage stay blocked
    const mxReq = createMockReq("http://localhost/api/products?category=off-road-motocross-riding-gear");
    const mxAnd = (ProductValidator.validateListQuery(mxReq).filters as any).$and;
    expect(matchesFilterDoc(mxAnd, blockedProducts[7])).toBe(true); // Raida TrailCraft Goggles
    expect(matchesFilterDoc(mxAnd, blockedProducts[0])).toBe(false); // Cramster Colt Lite Saddlebags 54L
  });

  it("does not apply riding-gear exclusions to helmet subcategories containing off-road-motocross (e.g. Axor X-Cross)", async () => {
    const {
      buildCategoryExclusionConditions,
      doesProductMatchCategoryFacet,
    } = await import("../product.category-constants");
    const { getCategoryRegexRule } = await import("../product.utils");

    const matchesClause = (clause: any, doc: Record<string, any>): boolean => {
      if (!clause || typeof clause !== "object") return true;
      if (Array.isArray(clause.$and)) {
        return clause.$and.every((sub: any) => matchesClause(sub, doc));
      }
      if (Array.isArray(clause.$or)) {
        return clause.$or.some((sub: any) => matchesClause(sub, doc));
      }
      for (const [key, cond] of Object.entries(clause)) {
        if (key === "$and" || key === "$or") continue;
        const val = doc[key];
        if (cond && typeof cond === "object" && !(cond instanceof RegExp)) {
          const op = cond as Record<string, any>;
          if (op.$not instanceof RegExp) {
            if (typeof val === "string" && op.$not.test(val)) return false;
          }
          if (Array.isArray(op.$in)) {
            const matched = Array.isArray(val)
              ? val.some((v) => op.$in.includes(v))
              : op.$in.includes(val);
            if (!matched) return false;
          }
          if (Array.isArray(op.$nin)) {
            const blocked = Array.isArray(val)
              ? val.some((v) => op.$nin.includes(v))
              : op.$nin.includes(val);
            if (blocked) return false;
          }
        } else if (cond instanceof RegExp) {
          if (typeof val !== "string" || !cond.test(val)) return false;
        }
      }
      return true;
    };

    const xCrossSlug = "axor-x-cross-off-road-motocross-helmets";
    const xCrossHelmet = {
      _id: "6cc000000000000000000001",
      name: "Axor X-Cross Dual Visor SC Dual Sport Matt Helmet",
      sku: "AXCDVSCORMH",
      categoryId: "motorcycle-helmets",
      categorySlugs: [
        "motorcycle-helmets",
        "off-road-helmets",
        xCrossSlug,
        "off-road-motocross-riding-gear",
      ],
      hiddenCategorySlugs: [],
    };
    const xCrossVisor = {
      _id: "6cc000000000000000000002",
      name: "Axor X-Cross Replacement Visor Clear",
      sku: "AXCXVISORCLR",
      categoryId: "helmet-accessories",
      categorySlugs: ["helmet-accessories", xCrossSlug],
      hiddenCategorySlugs: [],
    };

    // Query for nested URL path resolves to xCrossSlug and returns genuine X-Cross helmets
    const req = createMockReq(
      `http://localhost/api/products?category=motorcycle-helmets/off-road-helmets/${xCrossSlug}`
    );
    const andConditions = (
      ProductValidator.validateListQuery(req, undefined, { [xCrossSlug]: "off-road-helmets" })
        .filters as any
    ).$and;
    // Filter to category/name/slug/hidden clauses (skip stock/price/status clauses not populated on fixture)
    const catClauses = andConditions.filter(
      (c: any) =>
        !(
          c.slug?.$not ||
          c.$or?.some((s: any) => s.basePrice || s.allowBackorders)
        )
    );
    expect(matchesClause({ $and: catClauses }, xCrossHelmet)).toBe(true);
    expect(matchesClause({ $and: catClauses }, xCrossVisor)).toBe(false);

    // Facet matching stays in parity with listing query
    expect(doesProductMatchCategoryFacet(xCrossHelmet, xCrossSlug)).toBe(true);
    expect(doesProductMatchCategoryFacet(xCrossVisor, xCrossSlug)).toBe(false);

    // X-Cross helmet stays blocked on the Off-Road / Motocross Gear discipline page
    const mxGearReq = createMockReq(
      "http://localhost/api/products?category=off-road-motocross-riding-gear"
    );
    const mxGearCatClauses = (ProductValidator.validateListQuery(mxGearReq).filters as any).$and.filter(
      (c: any) =>
        !(
          c.slug?.$not ||
          c.$or?.some((s: any) => s.basePrice || s.allowBackorders)
        )
    );
    expect(matchesClause({ $and: mxGearCatClauses }, xCrossHelmet)).toBe(false);
    expect(doesProductMatchCategoryFacet(xCrossHelmet, "off-road-motocross-riding-gear")).toBe(
      false
    );

    // Helmet guardrail still applies to X-Cross (excludes standalone visors, pads, etc.)
    const xCrossExcludes = buildCategoryExclusionConditions(xCrossSlug);
    expect(xCrossExcludes.some((c: any) => c.categorySlugs?.$nin)).toBe(false);
    expect(getCategoryRegexRule(xCrossSlug).$or[0].$and).toBeUndefined();

    // Per-product Admin guardrail override (`forcedCategorySlugs`) allows ONLY the forced product
    const forcedMxHelmet = {
      ...xCrossHelmet,
      forcedCategorySlugs: ["off-road-motocross-riding-gear"],
    };
    expect(matchesClause({ $and: mxGearCatClauses }, forcedMxHelmet)).toBe(true);
    expect(matchesClause({ $and: mxGearCatClauses }, xCrossHelmet)).toBe(false);
    expect(doesProductMatchCategoryFacet(forcedMxHelmet, "off-road-motocross-riding-gear")).toBe(
      true
    );

    // Forcing off-road-motocross-riding-gear must NOT bypass riding-gear guardrails
    const rgReq = createMockReq("http://localhost/api/products?category=riding-gear");
    const rgCatClauses = (ProductValidator.validateListQuery(rgReq).filters as any).$and.filter(
      (c: any) =>
        !(
          c.slug?.$not ||
          c.$or?.some((s: any) => s.basePrice || s.allowBackorders)
        )
    );
    expect(matchesClause({ $and: rgCatClauses }, forcedMxHelmet)).toBe(false);
    expect(doesProductMatchCategoryFacet(forcedMxHelmet, "riding-gear")).toBe(false);

    // hiddenCategorySlugs still beats forcedCategorySlugs if both contain the same slug
    const forcedAndHidden = {
      ...forcedMxHelmet,
      hiddenCategorySlugs: ["off-road-motocross-riding-gear"],
    };
    expect(matchesClause({ $and: mxGearCatClauses }, forcedAndHidden)).toBe(false);
    expect(doesProductMatchCategoryFacet(forcedAndHidden, "off-road-motocross-riding-gear")).toBe(
      false
    );

    // On L2+ pages with inherited L1 guardrails, forcing the L2 slug bypasses the L1 guardrail
    const l2Slug = "smk-allterra-helmets";
    const l2Req = createMockReq(
      `http://localhost/api/products?category=motorcycle-helmets/off-road-helmets/${l2Slug}`
    );
    const l2CatClauses = (
      ProductValidator.validateListQuery(l2Req, undefined, { [l2Slug]: "off-road-helmets" })
        .filters as any
    ).$and.filter(
      (c: any) =>
        !(
          c.slug?.$not ||
          c.$or?.some((s: any) => s.basePrice || s.allowBackorders)
        )
    );
    const allterraWithBag = {
      _id: "6cc000000000000000000003",
      name: "SMK Allterra Helmet with Free Bag",
      categoryId: "off-road-helmets",
      categorySlugs: ["motorcycle-helmets", "off-road-helmets", l2Slug],
      hiddenCategorySlugs: [],
      forcedCategorySlugs: [],
    };
    expect(matchesClause({ $and: l2CatClauses }, allterraWithBag)).toBe(false);
    expect(
      matchesClause({ $and: l2CatClauses }, { ...allterraWithBag, forcedCategorySlugs: [l2Slug] })
    ).toBe(true);

    // Revalidation paths include forcedCategorySlugs
    const { collectProductRevalidatePaths } = await import(
      "../../../core/utils/storefrontRevalidate"
    );
    expect(
      collectProductRevalidatePaths({
        slug: "axor-x-cross-dual-visor",
        forcedCategorySlugs: ["off-road-motocross-riding-gear"],
      })
    ).toContain("/off-road-motocross-riding-gear");

    // Independent cross-excluded parent/child pairs do NOT inherit parent hiddenCategorySlugs
    const { buildParentHiddenCategoryCondition } = await import("../product.category-constants");
    expect(buildParentHiddenCategoryCondition("touring-pants", "riding-pants")).toBeNull();
    expect(buildParentHiddenCategoryCondition("short-biking-boots", "riding-boots")).toBeNull();
    expect(buildParentHiddenCategoryCondition("bike-phone-holders", "gadgets")).toBeNull();
    // Non-cross-excluded L2s still inherit parent hiddenCategorySlugs
    expect(
      buildParentHiddenCategoryCondition("buy-smk-stellar-helmets-online", "full-face-helmets")
    ).toEqual(
      expect.objectContaining({
        hiddenCategorySlugs: expect.objectContaining({
          $nin: expect.arrayContaining(["full-face-helmets"]),
        }),
      })
    );

    // Price-SEO child of full-face-helmets (`helmets-between-rs-6000-10000`) matches full-face, NOT off-road
    const priceReq = createMockReq(
      "http://localhost/api/products?category=helmets-between-rs-6000-10000"
    );
    const priceAnd = (
      ProductValidator.validateListQuery(priceReq, undefined, {
        "helmets-between-rs-6000-10000": "full-face-helmets",
      }).filters as any
    ).$and;
    const priceSeoOr = priceAnd.find((c: any) =>
      c.$or?.some((s: any) => s.categorySlugs === "helmets-between-rs-6000-10000")
    );
    expect(priceSeoOr).toBeDefined();
    // Dynamic branch of priceSeoOr must scope to full-face-helmets (NOT off-road-helmets)
    const dynamicParentBranch = priceSeoOr.$or.find((s: any) => Array.isArray(s.$and))?.$and?.[0];
    const dynamicJson = JSON.stringify(dynamicParentBranch);
    expect(dynamicJson).toContain("full-face-helmets");
    expect(dynamicJson).not.toContain("off-road-helmets");
  });

  it("honors per-product hiddenCategorySlugs on storefront queries without leaking into sibling categories or hiding from admin", async () => {
    const touringReq = createMockReq("http://localhost/api/products?category=touring-gear");
    const touringAnd = (ProductValidator.validateListQuery(touringReq).filters as any).$and;
    const touringHiddenCond = touringAnd.find((c: any) => c.hiddenCategorySlugs?.$nin);
    expect(touringHiddenCond).toBeDefined();
    expect(touringHiddenCond.hiddenCategorySlugs.$nin).toContain("touring-gear");
    expect(touringHiddenCond.hiddenCategorySlugs.$nin).toContain("motorcycle-touring-gear");

    // Admin view bypasses storefront hiddenCategorySlugs filtering so hidden items remain manageable
    const adminTouringReq = createMockReq("http://localhost/api/products?category=touring-gear&scope=admin");
    const adminTouringAnd = (ProductValidator.validateListQuery(adminTouringReq).filters as any).$and;
    expect(adminTouringAnd.some((c: any) => c.hiddenCategorySlugs?.$nin)).toBe(false);

    // Parent/child category isolation: hiding from bike-phone-holders does not hide from gadgets, and vice versa
    const gadgetsReq = createMockReq("http://localhost/api/products?category=gadgets");
    const gadgetsAnd = (ProductValidator.validateListQuery(gadgetsReq).filters as any).$and;
    const gadgetsHiddenCond = gadgetsAnd.find((c: any) => c.hiddenCategorySlugs?.$nin);
    expect(gadgetsHiddenCond.hiddenCategorySlugs.$nin).toContain("gadgets");
    expect(gadgetsHiddenCond.hiddenCategorySlugs.$nin).not.toContain("bike-phone-holders");

    // Partial update without hiddenCategorySlugs never overwrites existing overrides
    findByIdMock.mockResolvedValue({
      _id: "6b2222222222222222222222",
      name: "Cramster Colt Lite Saddlebags 54L",
      sku: "CR-SB-COLT2",
      slug: "cramster-colt-lite-saddlebags-54l",
      categorySlugs: ["saddle-bags-bikes", "touring-gear"],
      hiddenCategorySlugs: ["touring-gear"],
    });
    await ProductService.updateProduct("6b2222222222222222222222", { basePrice: 4800 });
    expect(updateMock.mock.calls[0][1].hiddenCategorySlugs).toBeUndefined();

    // Create/Update normalizes slugs & resolves 24-hex Category IDs in hiddenCategorySlugs
    const TOURING_ID = "6af1852d8ce2a255f3ce7999";
    categoryFindMock.mockReturnValue(makeExecChain([{ _id: TOURING_ID, slug: "touring-gear" }]));
    await ProductService.updateProduct("6b2222222222222222222222", {
      hiddenCategorySlugs: [TOURING_ID, " Riding-Gear.html ", "touring-gear"],
    });
    expect(updateMock.mock.calls[1][1].hiddenCategorySlugs).toEqual([
      "touring-gear",
      "riding-gear",
    ]);
  });

  it("keeps model-range leaf subcategories (ls2-ff800, smk-glide-modular-helmet) isolated when queried directly while modular-helmets still matches smk-glide", async () => {
    const { buildSearchSlugs } = await import("../product.category-constants");
    const { CategoryRepository } = await import("../../category/category.repository");

    expect(buildSearchSlugs("modular-helmets")).toContain("smk-glide-modular-helmet");
    expect(buildSearchSlugs("smk-glide-modular-helmet")).not.toContain("modular-helmets");
    expect(buildSearchSlugs("ls2-ff800-storm-ii-helmets-touring-range")).not.toContain(
      "full-face-helmets"
    );
    expect(buildSearchSlugs("full-face-helmets")).not.toContain(
      "ls2-ff800-storm-ii-helmets-touring-range"
    );
    // Ensure CategoryRepository alias lookup never conflates smk-glide with modular-helmets
    const aliases = (CategoryRepository as any).getCategoryAliases("smk-glide-modular-helmet");
    expect(aliases).not.toContain("modular-helmets");
  });
});

describe("DB-Backed Category Resolution, Bluetooth Helmets & Price-SEO Aliases", () => {
  const CAT_HELMETS_ID = "6aa000000000000000000001";
  const CAT_FF_ID = "6aa000000000000000000002";
  const CAT_APEX_ID = "6aa000000000000000000003";
  const CAT_CUSTOM_ID = "6aa000000000000000000004";
  const CAT_DELETED_ID = "6aa000000000000000000005";
  const CAT_MT_BLADE_ID = "6aa000000000000000000006";
  const CAT_CAM_ACC_ID = "6aa000000000000000000007";
  const CAT_ACTION_CAM_ID = "6aa000000000000000000008";
  const CAT_GADGETS_ID = "6aa000000000000000000009";
  const CAT_MERCH_ID = "6aa000000000000000000010";
  const CAT_PRICE_ID = "6aa000000000000000000011";
  const CAT_RG_ID = "6aa000000000000000000012";
  const CAT_ACC_ID = "6aa000000000000000000013";
  const CAT_PROT_RG_ID = "6aa000000000000000000014";
  const CAT_PROT_ACC_ID = "6aa000000000000000000015";

  const mockDbCats = [
    { _id: CAT_HELMETS_ID, name: "Motorcycle Helmets", slug: "motorcycle-helmets" },
    { _id: CAT_FF_ID, name: "Full Face Helmets", slug: "full-face-helmets", parentId: CAT_HELMETS_ID },
    { _id: CAT_APEX_ID, name: "Axor Apex Dual Visor Full Face Helmets", slug: "axor-apex-dual-visor-full-face-helmets", parentId: CAT_FF_ID },
    { _id: CAT_CUSTOM_ID, name: "Axor Apex Limited 2027", slug: "axor-apex-limited-2027", parentId: CAT_FF_ID },
    { _id: CAT_DELETED_ID, name: "Old Discontinued Apex", slug: "old-discontinued-apex", parentId: CAT_FF_ID, isDeleted: true },
    { _id: CAT_MT_BLADE_ID, name: "MT Blade 2 Helmets", slug: "mt-blade-2-helmets", parentId: CAT_FF_ID },
    { _id: CAT_GADGETS_ID, name: "Gadgets", slug: "gadgets" },
    { _id: CAT_ACTION_CAM_ID, name: "Action Cameras", slug: "action-cameras", parentId: CAT_GADGETS_ID },
    { _id: CAT_CAM_ACC_ID, name: "Camera Accessories", slug: "camera-accessories", parentId: CAT_ACTION_CAM_ID },
    { _id: CAT_MERCH_ID, name: "Merchandise", slug: "merchandise" },
    { _id: CAT_PRICE_ID, name: "Helmets Between Rs.5000-6000", slug: "helmets-between-rs-5000-6000", parentId: CAT_FF_ID },
    { _id: CAT_RG_ID, name: "Riding Gear", slug: "riding-gear" },
    { _id: CAT_ACC_ID, name: "Motorcycle Accessories", slug: "motorcycle-accessories-online" },
    { _id: CAT_PROT_RG_ID, name: "Protectors", slug: "protectors-armour", parentId: CAT_RG_ID },
    { _id: CAT_PROT_ACC_ID, name: "Protectors", slug: "bike-protectors", parentId: CAT_ACC_ID },
  ];

  it("preserves Axor Apex leaf slug, newly created Admin categories, and categoryIds while skipping Root Test 01, price-SEO, and deleted categories", async () => {
    const { resolveCategoriesWithDb } = await import("../product.category-constants");
    const res = resolveCategoriesWithDb({
      name: "Axor Apex Turbine Gloss Full Face Helmet",
      magentoCategories:
        "Root Test 01/Motorcycle Helmets/Full Face Helmet/Axor Apex Dual Visor Full Face Helmets," +
        "Root Test 01/Motorcycle Helmets/Full Face Helmet/Axor Apex Limited 2027," +
        "Root Test 01/Motorcycle Helmets/Full Face Helmet/Old Discontinued Apex," +
        "Root Test 01/Motorcycle Helmets/Full Face Helmet/Helmets Between Rs.5000-6000",
      dbCategories: mockDbCats,
    });

    expect(res.categorySlugs).toContain("full-face-helmets");
    expect(res.categorySlugs).toContain("motorcycle-helmets");
    expect(res.categorySlugs).toContain("axor-apex-dual-visor-full-face-helmets");
    expect(res.categorySlugs).toContain("axor-apex-limited-2027");
    expect(res.categorySlugs).not.toContain("helmets-between-rs-5000-6000");
    expect(res.categorySlugs).not.toContain("old-discontinued-apex");
    expect(res.categoryIds).toContain(CAT_APEX_ID);
    expect(res.categoryIds).toContain(CAT_CUSTOM_ID);
    expect(res.categoryIds).not.toContain(CAT_DELETED_ID);
    expect(res.skippedDeletedSlugs).toContain("old-discontinued-apex");
  });

  it("keeps domain anti-corruption guards active for dirty CSV rows while allowing Smart Bluetooth Helmets", async () => {
    const { resolveCategoriesWithDb } = await import("../product.category-constants");

    const visorRes = resolveCategoriesWithDb({
      name: "MT helmet visor for MT Mugello, Thunder3, Blade V12 Clear",
      magentoCategories: "Root Test 01/MT Blade 2 Helmets",
      dbCategories: mockDbCats,
    });
    expect(visorRes.categorySlugs).toContain("helmet-accessories");
    expect(visorRes.categorySlugs).not.toContain("mt-blade-2-helmets");

    const tshirtRes = resolveCategoriesWithDb({
      name: "Beast T-Shirt",
      magentoCategories: "Root Test 01/Gadgets/Action Cameras/Camera Accessories",
      dbCategories: mockDbCats,
    });
    expect(tshirtRes.categorySlugs).toContain("merchandise");
    expect(tshirtRes.categorySlugs).not.toContain("gadgets");
    expect(tshirtRes.categorySlugs).not.toContain("action-cameras");
    expect(tshirtRes.categorySlugs).not.toContain("camera-accessories");

    const btHelmetRes = resolveCategoriesWithDb({
      name: "Axor X Altor Apex Smart Bluetooth Helmet",
      magentoCategories:
        "Root Test 01/Motorcycle Helmets/Full Face Helmet/Axor Apex Dual Visor Full Face Helmets",
      dbCategories: mockDbCats,
    });
    expect(btHelmetRes.categorySlugs).toContain("motorcycle-helmets");
    expect(btHelmetRes.categorySlugs).toContain("full-face-helmets");
    expect(btHelmetRes.categorySlugs).toContain("axor-apex-dual-visor-full-face-helmets");

    const distinctTierRes = resolveCategoriesWithDb({
      name: "SMK Titan Carbon Fiber Gloss Helmet",
      magentoCategories:
        "Root Test 01/Motorcycle Helmets/Full Face Helmet/Premium Full Face Helmets",
      dbCategories: [
        ...mockDbCats,
        {
          _id: "6aa000000000000000000099",
          name: "Premium Full Face Helmets",
          slug: "premium-full-face-helmets",
          parentId: CAT_FF_ID,
        },
      ],
    });
    expect(distinctTierRes.categorySlugs).toContain("full-face-helmets");
    expect(distinctTierRes.categorySlugs).toContain("premium-full-face-helmets");
  });

  it("disambiguates duplicate category names by path parentId", async () => {
    const { resolveCategoriesWithDb } = await import("../product.category-constants");
    const bikeGuard = resolveCategoriesWithDb({
      name: "Headlight Protector for Royal Enfield Himalayan",
      magentoCategories: "Root Test 01/Motorcycle Accessories/Protectors",
      dbCategories: mockDbCats,
    });
    expect(bikeGuard.categorySlugs).toContain("bike-protectors");
    expect(bikeGuard.categorySlugs).not.toContain("protectors-armour");
  });

  it("protects Admin-moved products during additive backfill via requireParentAlreadyPresent", async () => {
    const { resolveCategoriesWithDb } = await import("../product.category-constants");

    const apexBackfill = resolveCategoriesWithDb({
      name: "Axor Apex Turbine Gloss Full Face Helmet",
      magentoCategories:
        "Root Test 01/Motorcycle Helmets/Full Face Helmet/Axor Apex Dual Visor Full Face Helmets",
      existingCategorySlugs: ["full-face-helmets", "motorcycle-helmets"],
      dbCategories: mockDbCats,
      requireParentAlreadyPresent: true,
    });
    expect(apexBackfill.addedLeafSlugs).toEqual(["axor-apex-dual-visor-full-face-helmets"]);
    expect(apexBackfill.categorySlugs).toEqual([
      "full-face-helmets",
      "motorcycle-helmets",
      "axor-apex-dual-visor-full-face-helmets",
    ]);

    const adminMovedBackfill = resolveCategoriesWithDb({
      name: "Beast T-Shirt",
      magentoCategories: "Root Test 01/Gadgets/Action Cameras/Camera Accessories",
      existingCategorySlugs: ["merchandise"],
      dbCategories: mockDbCats,
      requireParentAlreadyPresent: true,
    });
    expect(adminMovedBackfill.addedLeafSlugs).toEqual([]);
    expect(adminMovedBackfill.categorySlugs).toEqual(["merchandise"]);

    const tankBagRes = resolveCategoriesWithDb({
      name: "BBG Tank Bag",
      magentoCategories:
        "Root Test 01/Motorcycle Bags \\/ Bike Luggage/Tank Bags for bike,Root Test 01/Motorcycle Bags \\/ Bike Luggage/Motorcycle Tail Bags",
      existingCategorySlugs: ["tank-bags-bikes", "motorcycle-bags-bike-luggage"],
      dbCategories: [
        ...mockDbCats,
        { _id: "6aa000000000000000000101", name: "Motorcycle Bags / Bike Luggage", slug: "motorcycle-bags-bike-luggage" },
        { _id: "6aa000000000000000000102", name: "Tank Bags for bike", slug: "tank-bags-bikes", parentId: "6aa000000000000000000101" },
        { _id: "6aa000000000000000000103", name: "Motorcycle Tail Bags", slug: "motorcycle-tail-bags", parentId: "6aa000000000000000000101" },
      ],
      requireParentAlreadyPresent: true,
    });
    expect(tankBagRes.categorySlugs).not.toContain("motorcycle-tail-bags");

    const chestGuardRes = resolveCategoriesWithDb({
      name: "BBG Double Chest Guards",
      magentoCategories:
        "Root Test 01/Riding Gear/Riding Jackets | Bike Jackets/Protectors \\/ Armour,Root Test 01/Riding Gear/Racing Suits",
      existingCategorySlugs: ["protectors-armour", "riding-gear"],
      dbCategories: [
        ...mockDbCats,
        { _id: "6aa000000000000000000104", name: "Riding Jackets", slug: "riding-jackets", parentId: CAT_RG_ID },
        { _id: "6aa000000000000000000106", name: "Racing Suits", slug: "racing-suits", parentId: CAT_RG_ID },
      ],
      requireParentAlreadyPresent: true,
    });
    expect(chestGuardRes.categorySlugs).not.toContain("riding-jackets");
    expect(chestGuardRes.categorySlugs).not.toContain("racing-suits");

    const axorStreetBackfill = resolveCategoriesWithDb({
      name: "Axor Street Solid Gloss Helmet",
      magentoCategories: "Root Test 01/Axor Street Helmets",
      existingCategorySlugs: ["motorcycle-helmets", "full-face-helmets"],
      dbCategories: [
        ...mockDbCats,
        { _id: "6aa000000000000000000105", name: "Axor Street Helmets", slug: "axor-street-helmets" },
      ],
      requireParentAlreadyPresent: true,
    });
    expect(axorStreetBackfill.addedLeafSlugs).toEqual(["axor-street-helmets"]);
  });

  it("allows Smart Bluetooth Helmets on helmet pages while still excluding intercoms & headsets", async () => {
    const { buildCategoryExclusionConditions } = await import("../product.category-constants");

    for (const slug of ["full-face-helmets", "helmets", "modular-helmets"]) {
      const conds = buildCategoryExclusionConditions(slug);
      const nameConds = conds.filter((c: any) => c.name?.$not);
      expect(nameConds.some((c: any) => c.name.$not.test("Axor X Altor Apex Smart Bluetooth Helmet"))).toBe(false);
      expect(nameConds.some((c: any) => c.name.$not.test("BluArmor C50 Pro Bluetooth Communicator"))).toBe(true);
      expect(nameConds.some((c: any) => c.name.$not.test("SMK A2 helmet Bluetooth Headset"))).toBe(true);
    }
  });

  it("resolves all CSV price-SEO parent slugs via buildSearchSlugs and formats truthful paths", async () => {
    const { buildSearchSlugs, formatCategoryPathsFromSlugs, parsePriceSeoCategory } = await import(
      "../product.category-constants"
    );

    const cases: Array<[string, string]> = [
      ["motorcycle-riding-jackets-between-rs-6000-8000", "riding-jackets"],
      ["bike-gloves-below-rs-3000", "riding-gloves"],
      ["short-biker-gloves-between-rs-3000-4000", "short-motorbike-gloves"],
      ["short-biking-gloves-between-rs-4000-5000", "short-motorbike-gloves"],
      ["full-gauntlet-riding-gloves-between-rs-3000-4000", "full-gauntlet-gloves"],
    ];
    for (const [seoSlug, expectedParent] of cases) {
      const parsed = parsePriceSeoCategory(seoSlug);
      expect(parsed).not.toBeNull();
      expect(buildSearchSlugs(parsed!.parentSlug)).toContain(expectedParent);
    }

    const formatted = formatCategoryPathsFromSlugs(
      ["full-face-helmets", "axor-apex-dual-visor-full-face-helmets", "helmets-between-rs-5000-6000"],
      mockDbCats
    );
    expect(formatted).toContain("Motorcycle Helmets/Full Face Helmets/Axor Apex Dual Visor Full Face Helmets");
    expect(formatted.some((p) => /5000-6000/i.test(p))).toBe(false);
  });

  it("smart-diffs CSV categories so unchanged cells never overwrite Admin edits while edited CSV values apply", async () => {
    const { shouldSkipUnchangedCsvCategories } = await import("../product.category-constants");

    expect(
      shouldSkipUnchangedCsvCategories({
        incomingCategorySlugs: ["motorcycle-helmets", "full-face-helmets"],
        existing: { categorySlugs: ["full-face-helmets", "motorcycle-helmets"] },
      })
    ).toBe(true);

    expect(
      shouldSkipUnchangedCsvCategories({
        incomingCategorySlugs: ["full-face-helmets", "axor-apex-dual-visor-full-face-helmets"],
        existing: { categorySlugs: ["full-face-helmets", "motorcycle-helmets"] },
      })
    ).toBe(false);

    expect(
      shouldSkipUnchangedCsvCategories({
        incomingCategories: "Root Test 01/Gadgets/Action Cameras/Camera Accessories",
        existing: {
          categorySlugs: ["merchandise"],
          magentoCategories: "Root Test 01/Gadgets/Action Cameras/Camera Accessories",
        },
      })
    ).toBe(true);

    expect(
      shouldSkipUnchangedCsvCategories({
        incomingCategories: "Root Test 01/Merchandise",
        existing: {
          categorySlugs: ["action-cameras"],
          magentoCategories: "Root Test 01/Gadgets/Action Cameras/Camera Accessories",
        },
      })
    ).toBe(false);
  });

  it("applies edits when Admin modifies only the categories column in an exported CSV while skipping truly unchanged exports", async () => {
    const {
      formatCategoryPathsFromSlugs,
      resolveCsvExistingCategoryUpdate,
    } = await import("../product.category-constants");

    const existing = {
      categorySlugs: ["motorcycle-helmets", "full-face-helmets", "helmets-between-rs-5000-6000"],
      magentoCategories: "Root Test 01/Motorcycle Helmets,Root Test 01/Motorcycle Helmets/Full Face Helmet",
    };
    const exportedCats = formatCategoryPathsFromSlugs(existing.categorySlugs, mockDbCats).join(",");

    // 1. Re-uploading exported CSV unchanged (even with stale price slug in category_slugs) skips cleanly
    expect(
      resolveCsvExistingCategoryUpdate({
        name: "Axor Apex Turbine Gloss Helmet",
        rawCategories: exportedCats,
        explicitCategorySlugs: existing.categorySlugs,
        existing,
        dbCategories: mockDbCats,
      })
    ).toBeNull();

    // 2. Editing ONLY categories column while leaving category_slugs untouched still applies the edit
    const editedCatsOnly = `${exportedCats},Motorcycle Helmets/Full Face Helmets/Axor Apex Dual Visor Full Face Helmets`;
    const appliedFromCats = resolveCsvExistingCategoryUpdate({
      name: "Axor Apex Turbine Gloss Helmet",
      rawCategories: editedCatsOnly,
      explicitCategorySlugs: existing.categorySlugs,
      existing,
      dbCategories: mockDbCats,
    });
    expect(appliedFromCats).not.toBeNull();
    expect(appliedFromCats!.categorySlugs).toContain("axor-apex-dual-visor-full-face-helmets");
    expect(appliedFromCats!.categoryIds).toContain(CAT_APEX_ID);

    // 3. Editing category_slugs directly applies explicit slugs
    const appliedFromSlugs = resolveCsvExistingCategoryUpdate({
      name: "Axor Apex Turbine Gloss Helmet",
      rawCategories: exportedCats,
      explicitCategorySlugs: ["motorcycle-helmets", "full-face-helmets", "mt-blade-2-helmets"],
      existing,
      dbCategories: mockDbCats,
    });
    expect(appliedFromSlugs).not.toBeNull();
    expect(appliedFromSlugs!.categorySlugs).toContain("mt-blade-2-helmets");
    expect(appliedFromSlugs!.categoryIds).toContain(CAT_MT_BLADE_ID);
  });

  it("clears categoryIds and primary categoryId when Admin clears or replaces mapped categories in updateProduct", async () => {
    vi.clearAllMocks();
    updateMock.mockImplementation(async (_id, payload) => ({
      _id,
      ...payload,
    }));
    findByIdMock.mockResolvedValue({
      _id: "6b2222222222222222222222",
      name: "Axor Apex Turbine Helmet",
      sku: "AXOR-APEX-CLR",
      slug: "axor-apex-turbine-helmet",
      categoryId: CAT_APEX_ID,
      categorySlugs: ["axor-apex-dual-visor-full-face-helmets"],
      categoryIds: [CAT_APEX_ID],
    });
    categoryFindMock.mockReturnValue(makeExecChain([]));

    // 1. Clearing all categories clears categoryIds and primary categoryId
    await ProductService.updateProduct("6b2222222222222222222222", {
      categorySlugs: [],
    });
    expect(updateMock.mock.calls[0][1].categorySlugs).toEqual([]);
    expect(updateMock.mock.calls[0][1].categoryIds).toEqual([]);
    expect(updateMock.mock.calls[0][1].categoryId).toBe("");

    // 2. Replacing with unmapped slug when CategoryModel lookup succeeds clears stale categoryIds
    await ProductService.updateProduct("6b2222222222222222222222", {
      categorySlugs: ["temporary-unmapped-slug"],
    });
    expect(updateMock.mock.calls[1][1].categorySlugs).toEqual(["temporary-unmapped-slug"]);
    expect(updateMock.mock.calls[1][1].categoryIds).toEqual([]);
  });

  it("resolves hyphenated slug-format magentoCategories (e.g. RTMP riding-pants,riding-gear) in both full and backfill modes", async () => {
    const { resolveCategoriesWithDb } = await import("../product.category-constants");
    const CAT_PANTS_ID = "6aa000000000000000000120";
    const CAT_TOURING_PANTS_ID = "6aa000000000000000000121";
    const cats = [
      ...mockDbCats,
      { _id: CAT_PANTS_ID, name: "Riding Pants", slug: "riding-pants", parentId: CAT_RG_ID },
      { _id: CAT_TOURING_PANTS_ID, name: "Touring Pants", slug: "touring-pants", parentId: CAT_PANTS_ID },
    ];

    const rtmpBackfill = resolveCategoriesWithDb({
      name: "Raida Tourer Motorcycle Pants",
      magentoCategories: "riding-pants,riding-gear",
      existingCategorySlugs: ["riding-gear"],
      dbCategories: cats,
      requireParentAlreadyPresent: true,
    });
    expect(rtmpBackfill.addedLeafSlugs).toContain("riding-pants");
    expect(rtmpBackfill.categorySlugs).toContain("riding-pants");
    expect(rtmpBackfill.categoryIds).toContain(CAT_PANTS_ID);

    const touringPantsFull = resolveCategoriesWithDb({
      name: "Raida Tourer Motorcycle Pants",
      magentoCategories: "touring-pants,riding-gear",
      dbCategories: cats,
    });
    expect(touringPantsFull.categorySlugs).toContain("touring-pants");
    expect(touringPantsFull.categorySlugs).toContain("riding-pants");
    expect(touringPantsFull.categoryIds).toContain(CAT_TOURING_PANTS_ID);
  });

  it("keeps distinct subcategories isolated in CATEGORY_ALIAS_MAP while preserving one-way parent search expansion", async () => {
    const {
      CATEGORY_ALIAS_MAP,
      buildSearchSlugs,
      buildHiddenCategoryCheckSlugs,
      resolveCategoriesWithDb,
    } = await import("../product.category-constants");

    const getBidirectionalAliases = (slug: string): Set<string> => {
      const clean = slug.toLowerCase().trim();
      const set = new Set<string>(CATEGORY_ALIAS_MAP[clean] || []);
      for (const [key, list] of Object.entries(CATEGORY_ALIAS_MAP)) {
        if (list.includes(clean)) {
          set.add(key);
          for (const item of list) set.add(item);
        }
      }
      set.delete(clean);
      return set;
    };

    const isolatedPairs: Array<[string, string]> = [
      ["touring-pants", "riding-pants"],
      ["short-biking-boots", "sports-riding-shoes"],
      ["short-biking-boots", "motorcycle-riding-boots"],
      ["sports-riding-shoes", "motorcycle-riding-boots"],
      ["bike-phone-holders", "communicators"],
      ["bike-phone-holders", "gadgets"],
      ["communicators", "gadgets"],
      ["spares", "performance-parts"],
      ["protectors-armour", "protectors"],
      ["helmet-cleaners", "chain-care"],
      ["bike-auxiliary-lights", "bike-auxiliary-lights-filters-flashers"],
      ["full-face-helmets", "premium-full-face-helmets"],
      ["full-gauntlet-gloves", "premium-full-gauntlet-riding-gloves"],
      ["riding-jackets", "riding-jackets-motorcycle-jackets"],
      ["riding-jackets", "rynox-riding-jacket"],
      ["saddle-bags-bikes", "rynox-saddle-bags"],
      ["tank-bags-bikes", "rynox-tank-bags"],
      ["motorcycle-tail-bags", "rynox-tail-bags"],
    ];

    for (const [a, b] of isolatedPairs) {
      expect(getBidirectionalAliases(a).has(b), `${a} should not alias ${b}`).toBe(false);
      expect(getBidirectionalAliases(b).has(a), `${b} should not alias ${a}`).toBe(false);
    }

    // Leaf touring-pants does not leak all riding-pants; parent riding-pants keeps touring-pants & riding-jeans
    expect(buildSearchSlugs("touring-pants")).not.toContain("riding-pants");
    expect(buildSearchSlugs("riding-pants")).toContain("touring-pants");
    expect(buildSearchSlugs("riding-pants")).toContain("motorcycle-riding-jeans");
    expect(buildHiddenCategoryCheckSlugs("touring-pants")).not.toContain("riding-pants");
    expect(buildHiddenCategoryCheckSlugs("riding-pants")).not.toContain("touring-pants");

    // One-way parent expansion retains child/brand subcategories on storefront parent pages
    expect(buildSearchSlugs("full-face-helmets")).toContain("premium-full-face-helmets");
    expect(buildSearchSlugs("full-gauntlet-gloves")).toContain("premium-full-gauntlet-riding-gloves");
    expect(buildSearchSlugs("riding-jackets")).toContain("riding-jackets-motorcycle-jackets");
    expect(buildSearchSlugs("riding-jackets")).toContain("rynox-riding-jacket");
    expect(buildSearchSlugs("tank-bags-bikes")).toContain("rynox-tank-bags");
    expect(buildSearchSlugs("saddle-bags-bikes")).toContain("rynox-saddle-bags");
    expect(buildSearchSlugs("motorcycle-tail-bags")).toContain("rynox-tail-bags");
    expect(buildSearchSlugs("gadgets")).toContain("bike-phone-holders");
    expect(buildSearchSlugs("gadgets")).toContain("communicators");
    expect(buildSearchSlugs("bike-auxiliary-lights-filters-flashers")).toContain("bike-auxiliary-lights");
    expect(buildSearchSlugs("spares")).toContain("performance-parts");
    expect(buildSearchSlugs("motorcycle-riding-boots")).toContain("premium-riding-boots");
    expect(buildSearchSlugs("motorcycle-helmets")).toContain("premium-full-face-helmets");
    expect(buildSearchSlugs("riding-gear")).toContain("riding-jackets-motorcycle-jackets");

    // resolveCategoriesWithDb keeps touring-pants alongside riding-pants when riding-pants already exists
    const CAT_PANTS_ID = "6af185228ce2a255f3ce798c";
    const CAT_TOURING_PANTS_ID = "6af185228ce2a255f3ce7990";
    const resolved = resolveCategoriesWithDb({
      name: "Solace Ion Air Mesh Riding Pants Black",
      magentoCategories: "Riding Gear/Riding Pants/Touring Pants",
      existingCategorySlugs: ["riding-gear", "riding-pants"],
      dbCategories: [
        ...mockDbCats,
        { _id: CAT_PANTS_ID, name: "Riding Pants", slug: "riding-pants", parentId: CAT_RG_ID },
        { _id: CAT_TOURING_PANTS_ID, name: "Touring Pants", slug: "touring-pants", parentId: CAT_PANTS_ID },
      ],
      requireParentAlreadyPresent: true,
    });
    expect(resolved.addedLeafSlugs).toContain("touring-pants");
    expect(resolved.categorySlugs).toContain("riding-pants");
    expect(resolved.categorySlugs).toContain("touring-pants");
    expect(resolved.categoryIds).toContain(CAT_TOURING_PANTS_ID);
  });

  it("normalizes non-hex category slugs and includes a 24-hex primary categoryId slug even when categorySlugs is non-empty", async () => {
    const CAT_RG_HEX = "6af1851f8ce2a255f3ce797c";
    const CAT_PANTS_HEX = "6af185228ce2a255f3ce798c";
    const CAT_TP_HEX = "6af185228ce2a255f3ce7990";

    categoryFindMock.mockReturnValue(
      makeExecChain([
        { _id: CAT_TP_HEX, slug: "touring-pants" },
        { _id: CAT_RG_HEX, slug: "riding-gear" },
        { _id: CAT_PANTS_HEX, slug: "riding-pants" },
      ])
    );

    await ProductService.createProduct({
      name: "Solace Ion Air Mesh Riding Pants Black",
      sku: "SOL-IONAIR-BLK-NORM",
      basePrice: 8950,
      categoryId: CAT_TP_HEX,
      categorySlugs: ["/Riding-Gear.html", "RIDING-PANTS"],
      description: "Mesh touring pants",
      qty: 0,
      stockStatus: 0,
    });

    const savedPayload = createMock.mock.calls[0][0];
    expect(savedPayload.categoryId).toBe(CAT_TP_HEX);
    expect(savedPayload.categorySlugs).toContain("riding-gear");
    expect(savedPayload.categorySlugs).toContain("riding-pants");
    expect(savedPayload.categorySlugs).toContain("touring-pants");
    expect(savedPayload.categoryIds).toContain(CAT_TP_HEX);
    expect(savedPayload.categorySlugs).not.toContain("/Riding-Gear.html");
    expect(savedPayload.categorySlugs).not.toContain("RIDING-PANTS");
  });

  it("normalizes hiddenCategorySlugs on createProduct and maps all active subcategories in buildSearchSlugs and LEAF_TO_PARENT_MAP", async () => {
    const CAT_TP_HEX = "6af185228ce2a255f3ce7990";
    createMock.mockClear();
    categoryFindMock.mockReturnValue(
      makeExecChain([{ _id: CAT_TP_HEX, slug: "touring-pants" }])
    );

    await ProductService.createProduct({
      name: "Create Hidden Slugs Product",
      sku: "CREATE-HIDDEN-NORM-01",
      basePrice: 5000,
      categoryId: "riding-gear",
      categorySlugs: ["riding-gear", "riding-pants", "touring-pants"],
      hiddenCategorySlugs: [CAT_TP_HEX, "RIDING-PANTS.html"],
      forcedCategorySlugs: [CAT_TP_HEX, "OFF-ROAD-MOTOCROSS-RIDING-GEAR.html"],
      description: "Test create hiddenCategorySlugs normalization",
      qty: 1,
      stockStatus: 1,
    });

    expect(createMock).toHaveBeenCalledTimes(1);
    const savedPayload = createMock.mock.calls[0][0];
    expect(savedPayload.hiddenCategorySlugs).toEqual(["touring-pants", "riding-pants"]);
    expect(savedPayload.forcedCategorySlugs).toEqual([
      "touring-pants",
      "off-road-motocross-riding-gear",
    ]);

    const { buildSearchSlugs, LEAF_TO_PARENT_MAP } = await import("../product.category-constants");
    expect(buildSearchSlugs("riding-pants")).toEqual(
      expect.arrayContaining(["premium-riding-pants", "sports-pants"])
    );
    expect(buildSearchSlugs("riding-jackets")).toEqual(
      expect.arrayContaining(["touring-jackets", "ls2-riding-jackets", "premium-mesh-riding-jackets"])
    );
    expect(buildSearchSlugs("motorcycle-riding-boots")).toContain("touring-boots");
    expect(buildSearchSlugs("riding-gloves")).toEqual(
      expect.arrayContaining(["touring-gloves", "rynox-gloves", "royal-enfield-gloves", "premium-short-gloves"])
    );
    expect(buildSearchSlugs("short-motorbike-gloves")).toContain("premium-short-gloves");

    expect(LEAF_TO_PARENT_MAP["riding-jackets-motorcycle-jackets"]).toBe("riding-gear");
    expect(LEAF_TO_PARENT_MAP["rynox-riding-jacket"]).toBe("riding-gear");
    expect(LEAF_TO_PARENT_MAP["touring-jackets"]).toBe("riding-gear");
    expect(LEAF_TO_PARENT_MAP["ls2-riding-jackets"]).toBe("riding-gear");
    expect(LEAF_TO_PARENT_MAP["premium-mesh-riding-jackets"]).toBe("riding-gear");
    expect(LEAF_TO_PARENT_MAP["premium-riding-pants"]).toBe("riding-gear");
    expect(LEAF_TO_PARENT_MAP["sports-pants"]).toBe("riding-gear");
    expect(LEAF_TO_PARENT_MAP["touring-boots"]).toBe("riding-gear");
    expect(LEAF_TO_PARENT_MAP["premium-riding-boots"]).toBe("riding-gear");
    expect(LEAF_TO_PARENT_MAP["touring-gloves"]).toBe("riding-gear");
    expect(LEAF_TO_PARENT_MAP["rynox-gloves"]).toBe("riding-gear");
    expect(LEAF_TO_PARENT_MAP["royal-enfield-gloves"]).toBe("riding-gear");
    expect(LEAF_TO_PARENT_MAP["premium-short-gloves"]).toBe("riding-gear");
    expect(LEAF_TO_PARENT_MAP["premium-full-gauntlet-riding-gloves"]).toBe("riding-gear");
    expect(LEAF_TO_PARENT_MAP["rynox-saddle-bags"]).toBe("motorcycle-bags-bike-luggage");
    expect(LEAF_TO_PARENT_MAP["rynox-tank-bags"]).toBe("motorcycle-bags-bike-luggage");
    expect(LEAF_TO_PARENT_MAP["rynox-tail-bags"]).toBe("motorcycle-bags-bike-luggage");
    expect(LEAF_TO_PARENT_MAP["protectors"]).toBe("motorcycle-accessories-online");
  });
});
