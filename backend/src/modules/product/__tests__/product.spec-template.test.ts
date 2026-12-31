import { describe, it, expect, vi, beforeEach } from "vitest";

const {
  findBySlugMock,
  findByIdMock,
  categoryFindMock,
  categoryFindOneMock,
  catRepoFindByIdMock,
  catRepoFindBySlugMock,
} = vi.hoisted(() => ({
  findBySlugMock: vi.fn(),
  findByIdMock: vi.fn(),
  categoryFindMock: vi.fn(),
  categoryFindOneMock: vi.fn(),
  catRepoFindByIdMock: vi.fn(),
  catRepoFindBySlugMock: vi.fn(),
}));

vi.mock("../product.repository", () => ({
  ProductRepository: {
    findBySlug: findBySlugMock,
    findById: findByIdMock,
  },
}));

vi.mock("../../category/category.model", () => ({
  CategoryModel: {
    find: categoryFindMock,
    findOne: categoryFindOneMock,
  },
}));

vi.mock("../../category/category.repository", () => ({
  CategoryRepository: {
    findById: catRepoFindByIdMock,
    findBySlug: catRepoFindBySlugMock,
  },
}));

vi.mock("../../brand/brand.service", () => ({
  BrandService: {
    getAllBrands: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("../../brand/brand.model", () => ({
  BrandModel: {
    findById: vi.fn().mockReturnValue({ lean: () => ({ exec: vi.fn().mockResolvedValue(null) }) }),
    findOne: vi.fn().mockReturnValue({ lean: () => ({ exec: vi.fn().mockResolvedValue(null) }) }),
  },
}));

vi.mock("../../../core/cache/redis", () => ({
  getCache: vi.fn().mockResolvedValue(null),
  setCache: vi.fn().mockResolvedValue(undefined),
  deleteCache: vi.fn().mockResolvedValue(undefined),
  clearProductCaches: vi.fn().mockResolvedValue(undefined),
  getOrSetSWR: vi.fn(async (_key: string, fetcher: () => Promise<any>) => fetcher()),
  applyTtlJitter: vi.fn((seconds: number) => seconds),
  bumpCacheVersion: vi.fn().mockResolvedValue("1"),
  markCacheDirty: vi.fn().mockResolvedValue(undefined),
}));

import { ProductService } from "../product.service";

function makeExecChain(result: unknown) {
  return {
    lean: () => ({
      exec: vi.fn().mockResolvedValue(result),
    }),
  };
}

describe("ProductService.getProductBySlug — Category Specifications & Attributes Template", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    categoryFindOneMock.mockReturnValue(makeExecChain(null));
    catRepoFindByIdMock.mockResolvedValue(null);
    catRepoFindBySlugMock.mockResolvedValue(null);
  });

  it("resolves PDP specifications strictly from the category's specDefinitions template", async () => {
    findBySlugMock.mockResolvedValue({
      _id: "prod_dry_bag",
      name: "Rynox Expedition Dry Bag 2 - Stormproof - 15 ltr",
      slug: "rynox-expedition-dry-bag-2",
      sku: "RYN-DRY-BAG-2",
      categoryId: "motorcycle-bags-bike-luggage",
      categorySlugs: ["motorcycle-bags-bike-luggage"],
      basePrice: 1450,
      description: "<p>Dry bag description</p><ul><li>Compatibility: Universal</li></ul>",
      attributes: {
        suitable_for_tank: "No",
        convertible_in_backpack: "No",
        magnetic_non_magnetic: "Non Magnetic",
      },
      images: [],
      variants: [],
    });

    categoryFindMock.mockReturnValue(
      makeExecChain([
        {
          _id: "cat_luggage",
          name: "Motorcycle Bags / Bike Luggage",
          slug: "motorcycle-bags-bike-luggage",
          attributeSetCode: "Saddle Bag",
          specDefinitions: [
            { key: "capacity", label: "Luggage Volume / Capacity" },
            { key: "magnetic_non_magnetic", label: "Mounting System" },
            { key: "convertible_in_backpack", label: "Backpack / Shoulder Conversion" },
          ],
        },
      ])
    );

    const product = await ProductService.getProductBySlug("rynox-expedition-dry-bag-2");

    expect(product.categorySpecTemplate).toHaveLength(3);
    expect(product.specifications).toEqual([
      {
        key: "capacity",
        label: "Luggage Volume / Capacity",
        value: "15 Litres",
        isHighlight: false,
      },
      {
        key: "magnetic_non_magnetic",
        label: "Mounting System",
        value: "Non Magnetic",
        isHighlight: false,
      },
      {
        key: "convertible_in_backpack",
        label: "Backpack / Shoulder Conversion",
        value: "No",
        isHighlight: false,
      },
    ]);
    // Unconfigured attribute must NOT be auto-generated
    expect(product.specifications?.find((s) => s.key === "suitable_for_tank")).toBeUndefined();
  });

  it("extracts missing template specifications from product description & origin on PDP using hardened rules", async () => {
    findBySlugMock.mockResolvedValue({
      _id: "prod_dry_bag_minimal_attrs",
      name: "Rynox Expedition Dry Bag 2 - Stormproof - 15 ltr",
      slug: "rynox-expedition-dry-bag-2-minimal",
      sku: "RYN-DRY-BAG-MIN",
      categoryId: "other-luggage",
      categorySlugs: ["other-luggage"],
      basePrice: 1450,
      countryOfManufacture: "India",
      shortDescription: "<p>100% waterproof 15 ltr. capacity dry bag.</p>",
      description: "<p>Constructed from vinyl coated waterproof fabric with heat welded seams and roll-top closure.</p>",
      attributes: {
        condition: "New",
        country_of_origin: "India",
      },
      images: [],
      variants: [],
    });

    categoryFindMock.mockReturnValue(
      makeExecChain([
        {
          _id: "cat_other_luggage",
          name: "Other Luggage",
          slug: "other-luggage",
          attributeSetCode: "Default",
          specDefinitions: [
            { key: "material", label: "Material / Construction" },
            { key: "waterproof", label: "Water Resistance" },
            { key: "country_of_origin", label: "Country of Origin" },
            { key: "warranty", label: "Warranty Period" },
          ],
        },
      ])
    );

    const product = await ProductService.getProductBySlug("rynox-expedition-dry-bag-2-minimal");

    expect(product.specifications?.map((s) => ({ label: s.label, value: s.value }))).toEqual([
      { label: "Material / Construction", value: "Vinyl-Coated Waterproof Fabric" },
      { label: "Water Resistance", value: "100% Waterproof (Heat-Welded Seams)" },
      { label: "Country of Origin", value: "India" },
    ]);
  });

  it("inherits parent category specDefinitions when child category template is empty", async () => {
    findBySlugMock.mockResolvedValue({
      _id: "prod_dry_bag_child",
      name: "Dry Bag Child",
      slug: "dry-bag-child",
      sku: "DRY-CHILD",
      categoryId: "dry-bags",
      categorySlugs: ["dry-bags"],
      basePrice: 1500,
      description: "<p>Description</p>",
      attributes: {
        waterproof_rating: "IPX6 Seam Welded",
        suitable_for_tank: "No",
      },
      images: [],
      variants: [],
    });

    categoryFindMock.mockReturnValue(
      makeExecChain([
        {
          _id: "cat_dry_bags",
          name: "Dry Bags",
          slug: "dry-bags",
          parentId: "cat_luggage_parent",
          specDefinitions: [],
        },
      ])
    );

    categoryFindOneMock.mockReturnValue(
      makeExecChain({
        _id: "cat_luggage_parent",
        name: "Motorcycle Bags / Bike Luggage",
        slug: "motorcycle-bags-bike-luggage",
        specDefinitions: [
          { key: "waterproof_rating", label: "Waterproof Rating" },
        ],
      })
    );

    const product = await ProductService.getProductBySlug("dry-bag-child");

    expect(product.specifications).toEqual([
      {
        key: "waterproof_rating",
        label: "Waterproof Rating",
        value: "IPX6 Seam Welded",
        isHighlight: false,
      },
    ]);
  });

  it("resolves chain-sprocket-kits custom template via categoryIds when parent bike-spares is primary", async () => {
    const cskObjectId = "64f000000000000000000002";
    const sparesObjectId = "64f000000000000000000001";

    findBySlugMock.mockResolvedValue({
      _id: "prod_rolon_csk",
      name: "Rolon Chain Sprocket Kit for Yamaha R15 V3",
      slug: "rolon-chain-sprocket-kit-r15-v3",
      sku: "ROL-R15-V3",
      categoryId: "bike-spares",
      categorySlugs: ["bike-spares"],
      categoryIds: [sparesObjectId, cskObjectId],
      attributeSetCode: "Spares, Accessories, Exhausts",
      basePrice: 1850,
      description:
        "<ul><li>Front Sprocket: 14T</li><li>Rear Sprocket: 48T</li><li>Chain: 428H-128L O-Ring</li></ul>",
      attributes: {},
      images: [],
      variants: [],
    });

    categoryFindMock.mockReturnValue(
      makeExecChain([
        {
          _id: sparesObjectId,
          name: "Bike Spares",
          slug: "bike-spares",
          specDefinitions: [],
        },
        {
          _id: cskObjectId,
          name: "Chain Sprocket Kits",
          slug: "chain-sprocket-kits",
          parentId: sparesObjectId,
          specDefinitions: [
            { key: "front_sprocket_teeth", label: "Front Sprocket Teeth" },
            { key: "rear_sprocket_teeth", label: "Rear Sprocket Teeth" },
            { key: "chain_links", label: "Chain Links" },
            { key: "motorcycle_model", label: "Motorcycle Model" },
          ],
        },
      ])
    );

    const product = await ProductService.getProductBySlug("rolon-chain-sprocket-kit-r15-v3");

    expect(categoryFindMock).toHaveBeenCalledWith(
      expect.objectContaining({
        $or: expect.arrayContaining([
          { _id: { $in: [sparesObjectId, cskObjectId] } },
        ]),
      })
    );
    expect(product.categorySpecTemplate).toHaveLength(4);
    expect(product.specifications?.map((s) => ({ key: s.key, value: s.value }))).toEqual([
      { key: "front_sprocket_teeth", value: "14T" },
      { key: "rear_sprocket_teeth", value: "48T" },
      { key: "chain_links", value: "128 Links" },
      { key: "motorcycle_model", value: "Yamaha R15 V3" },
    ]);
  });

  it("auto-fills custom category Quick-Pick preset chips from description on PDP while blocking negations and FAQ noise", async () => {
    findBySlugMock.mockResolvedValue({
      _id: "prod_helmet_chips",
      name: "Axor Apex Helmet",
      slug: "axor-apex-helmet-chips",
      sku: "AXOR-CHIPS-1",
      categoryId: "motorcycle-helmets",
      categorySlugs: ["motorcycle-helmets"],
      basePrice: 4999,
      description: `
        <p>Built with ECE 22.06 and ISI certification. Not DOT certified. Comes with Dark Smoke visor.</p>
        <h3>Frequently Asked Questions</h3>
        <p><strong>Q1:</strong> Is there a Snell version?</p>
        <p><strong>A1:</strong> Yes, check our Snell M2020 racing model.</p>
      `,
      attributes: {},
      images: [],
      variants: [],
    });

    categoryFindMock.mockReturnValue(
      makeExecChain([
        {
          _id: "cat_mh",
          name: "Motorcycle Helmets",
          slug: "motorcycle-helmets",
          specDefinitions: [
            {
              key: "safety_approvals",
              label: "Safety Approvals",
              multiSelect: true,
              presets: ["BIS/ISI", "DOT", "ECE 22.06", "ECE 22.05", "Snell"],
            },
            {
              key: "visor_finish",
              label: "Visor Finish",
              presets: ["Clear", "Dark Smoke", "Iridium Blue"],
            },
          ],
        },
      ])
    );

    const product = await ProductService.getProductBySlug("axor-apex-helmet-chips");
    expect(product.specifications).toEqual([
      {
        key: "safety_approvals",
        label: "Safety Approvals",
        value: "BIS/ISI & ECE 22.06",
        isHighlight: true,
      },
      {
        key: "visor_finish",
        label: "Visor Finish",
        value: "Dark Smoke",
        isHighlight: false,
      },
    ]);
  });

  it("prevents stale magentoCategories and unrelated secondary subcategories from hijacking the primary category template", async () => {
    findBySlugMock.mockResolvedValue({
      _id: "prod_helmet_stale_magento",
      name: "Axor Apex Helmet",
      slug: "axor-apex-helmet",
      sku: "AXOR-APEX-1",
      categoryId: "full-face-helmets",
      categorySlugs: ["full-face-helmets", "riding-gloves"],
      magentoCategories: "Root/Motorcycle Bags/Saddle Bags",
      basePrice: 4999,
      attributes: {
        material: "Polycarbonate",
      },
      images: [],
      variants: [],
    });

    categoryFindMock.mockReturnValue(
      makeExecChain([
        {
          _id: "cat_ffh",
          name: "Full Face Helmets",
          slug: "full-face-helmets",
          attributeSetCode: "Helmets",
          specDefinitions: [{ key: "material", label: "Shell Material" }],
        },
        {
          _id: "cat_gloves",
          name: "Riding Gloves",
          slug: "riding-gloves",
          parentId: "riding-gear",
          attributeSetCode: "Gloves",
          specDefinitions: [{ key: "knuckle_protection", label: "Knuckle Armor" }],
        },
      ])
    );

    const product = await ProductService.getProductBySlug("axor-apex-helmet");
    expect(product.categorySpecTemplate).toEqual([
      { key: "material", label: "Shell Material" },
    ]);
    expect(product.specifications).toEqual([
      { key: "material", label: "Shell Material", value: "Polycarbonate", isHighlight: false },
    ]);
    expect(categoryFindMock).toHaveBeenCalledTimes(1);
  });

  it("extracts exact-key 2-column HTML specification tables on PDP while rejecting prose sentences and comparison matrices", async () => {
    findBySlugMock.mockResolvedValue({
      _id: "prod_table_strict",
      name: "MadDog Scout Light",
      slug: "maddog-scout-light",
      sku: "MD-SCOUT",
      categoryId: "aux-lights",
      categorySlugs: ["aux-lights"],
      basePrice: 5500,
      description: `
        <table>
          <tr><th>Color</th><td>Black</td></tr>
          <tr><th>Voltage</th><td>12V</td></tr>
          <tr><th>Color Temperature</th><td>5000K - 5700K</td></tr>
        </table>
        <table>
          <tr><th>Model</th><th>Scout</th><th>Alpha</th></tr>
          <tr><td>Voltage</td><td>12V</td><td>24V</td></tr>
        </table>
      `,
      attributes: {},
      images: [],
      variants: [],
    });

    categoryFindMock.mockReturnValue(
      makeExecChain([
        {
          _id: "cat_aux",
          name: "Auxiliary Lights",
          slug: "aux-lights",
          specDefinitions: [
            { key: "voltage", label: "Voltage" },
            { key: "color_temperature", label: "Color Temperature" },
          ],
        },
      ])
    );

    const product = await ProductService.getProductBySlug("maddog-scout-light");
    expect(product.specifications).toEqual([
      { key: "voltage", label: "Voltage", value: "12V", isHighlight: false },
      { key: "color_temperature", label: "Color Temperature", value: "5000K - 5700K", isHighlight: false },
    ]);
  });
});
