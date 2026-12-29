import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const useProductFormContextMock = vi.fn();
vi.mock("../components/product-form/ProductFormContext", () => ({
  useProductFormContext: () => useProductFormContextMock(),
}));

import { computeStorefrontCategoryVisibility } from "../components/product-form/storefrontVisibility.utils";
import { StorefrontCategoryVisibilityPanel } from "../components/product-form/tabs/StorefrontCategoryVisibilityPanel";

const TEST_CATEGORY_TREE = [
  {
    _id: "id-luggage",
    name: "Luggage",
    slug: "motorcycle-bags-bike-luggage",
    includeInMenu: true,
    children: [
      {
        _id: "id-saddle",
        name: "Saddle Bags for bikes",
        slug: "saddle-bags-bikes",
        includeInMenu: true,
        children: [],
      },
    ],
  },
  {
    _id: "id-rg",
    name: "Riding Gear",
    slug: "riding-gear",
    includeInMenu: true,
    children: [
      {
        _id: "id-touring",
        name: "Touring Gear",
        slug: "touring-gear",
        includeInMenu: true,
        children: [],
      },
    ],
  },
];

describe("Storefront Category Visibility Preview & Instant Hide Override", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows assigned categories, parent expansion, guard-blocked riding-gear, and admin hidden overrides accurately", () => {
    const entries = computeStorefrontCategoryVisibility({
      productName: "Cramster Colt Lite Saddlebags 54L",
      categoryId: "saddle-bags-bikes",
      categorySlugs: ["saddle-bags-bikes", "touring-gear"],
      hiddenCategorySlugs: ["touring-gear"],
      dbCategories: TEST_CATEGORY_TREE,
    });

    const bySlug = new Map(entries.map((e) => [e.slug, e]));
    expect(bySlug.get("saddle-bags-bikes")?.status).toBe("visible");
    expect(bySlug.get("saddle-bags-bikes")?.source).toBe("primary");
    expect(bySlug.get("motorcycle-bags-bike-luggage")?.status).toBe("visible");
    expect(bySlug.get("motorcycle-bags-bike-luggage")?.source).toBe("parent");
    expect(bySlug.get("touring-gear")?.status).toBe("hidden_by_admin");
    expect(bySlug.get("riding-gear")?.status).toBe("auto_blocked");
  });

  it("displays clear Live vs Hidden states and instant-saves Hide from page and Unhide actions without separate Save", () => {
    let hiddenState: string[] = [];
    const setHiddenCategorySlugs = vi.fn();
    const updateHiddenCategorySlugs = vi.fn(async (nextSlugs: string[]) => {
      hiddenState = nextSlugs;
    });

    useProductFormContextMock.mockReturnValue({
      mode: "edit",
      name: "Cramster Colt Lite Saddlebags 54L",
      categoryId: "saddle-bags-bikes",
      categorySlugs: ["saddle-bags-bikes", "touring-gear"],
      hiddenCategorySlugs: hiddenState,
      setHiddenCategorySlugs,
      updateHiddenCategorySlugs,
      isSavingCategoryVisibility: false,
      categoryTree: TEST_CATEGORY_TREE,
      status: "published",
      visibility: "Catalog, Search",
    });

    const { rerender } = render(<StorefrontCategoryVisibilityPanel />);

    // Collapsed by default until admin opens the visibility drawer
    expect(screen.queryByRole("button", { name: /Hide from page/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Storefront Category Visibility/i }));

    expect(screen.getAllByText(/Live on Page/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/Auto-Guard Blocked/i)).toBeDefined();
    expect(screen.getByText("/motorcycle-bags-bike-luggage/saddle-bags-bikes")).toBeDefined();

    // Hide Touring Gear (index 1: Primary Saddle Bags [0], Tagged Touring Gear [1], Parent Luggage [2])
    const hideButtons = screen.getAllByRole("button", { name: /Hide from page/i });
    expect(hideButtons.length).toBe(3);
    fireEvent.click(hideButtons[1]);

    expect(updateHiddenCategorySlugs).toHaveBeenCalledWith(
      ["touring-gear"],
      expect.stringContaining("Touring Gear")
    );

    // Re-render with updated state showing solid HIDDEN ON STOREFRONT pill + Unhide button
    useProductFormContextMock.mockReturnValue({
      mode: "edit",
      name: "Cramster Colt Lite Saddlebags 54L",
      categoryId: "saddle-bags-bikes",
      categorySlugs: ["saddle-bags-bikes", "touring-gear"],
      hiddenCategorySlugs: hiddenState,
      setHiddenCategorySlugs,
      updateHiddenCategorySlugs,
      isSavingCategoryVisibility: false,
      categoryTree: TEST_CATEGORY_TREE,
      status: "published",
      visibility: "Catalog, Search",
    });
    rerender(<StorefrontCategoryVisibilityPanel />);

    expect(screen.getByText(/Hidden on Storefront/i)).toBeDefined();
    expect(screen.getByText(/Hidden by Admin Override \(1\)/i)).toBeDefined();

    const restoreBtn = screen.getByRole("button", { name: /^Unhide$/i });
    fireEvent.click(restoreBtn);
    expect(updateHiddenCategorySlugs).toHaveBeenLastCalledWith(
      [],
      expect.stringContaining("Touring Gear")
    );
  });

  it("tracks riding-gear, riding-pants, and touring-pants distinctly so hiding riding-pants does not hide touring-pants", () => {
    const pantsTree = [
      {
        _id: "id-rg",
        name: "Riding Gear",
        slug: "riding-gear",
        includeInMenu: true,
        children: [
          {
            _id: "id-rp",
            name: "Riding Pants",
            slug: "riding-pants",
            includeInMenu: true,
            children: [
              {
                _id: "id-tp",
                name: "Touring Pants",
                slug: "touring-pants",
                includeInMenu: true,
                children: [],
              },
            ],
          },
        ],
      },
    ];

    const entries = computeStorefrontCategoryVisibility({
      productName: "Solace Ion Air Mesh Riding Pants Black",
      categoryId: "riding-gear",
      categorySlugs: ["riding-gear", "riding-pants", "touring-pants"],
      hiddenCategorySlugs: ["riding-pants"],
      dbCategories: pantsTree,
    });

    const bySlug = new Map(entries.map((e) => [e.slug, e]));
    expect(bySlug.get("riding-gear")?.status).toBe("visible");
    expect(bySlug.get("riding-pants")?.status).toBe("hidden_by_admin");
    expect(bySlug.get("touring-pants")?.status).toBe("visible");
    expect(bySlug.get("touring-pants")?.source).toBe("additional");
  });

  it("shows matching dynamic price-range SEO categories in Admin visibility preview and allows hiding them independently", () => {
    const helmetTree = [
      {
        _id: "id-helmets",
        name: "Motorcycle Helmets",
        slug: "motorcycle-helmets",
        includeInMenu: true,
        children: [
          {
            _id: "id-ff",
            name: "Full Face Helmets",
            slug: "full-face-helmets",
            includeInMenu: true,
            children: [
              {
                _id: "id-typhoon",
                name: "SMK Typhoon Full Face Touring Helmets",
                slug: "smk-typhoon-full-face-touring-helmets",
                includeInMenu: false,
                children: [],
              },
              {
                _id: "id-5000-6000",
                name: "Helmets Between Rs.5000-6000",
                slug: "helmets-between-rs-5000-6000",
                includeInMenu: false,
                children: [],
              },
              {
                _id: "id-6000-10000",
                name: "Helmets Between Rs.6000-10000",
                slug: "helmets-between-rs-6000-10000",
                includeInMenu: false,
                children: [],
              },
            ],
          },
        ],
      },
    ];

    const dynamicEntries = computeStorefrontCategoryVisibility({
      productName: "SMK Typhoon Sparko Matt Helmet",
      categoryId: "motorcycle-helmets",
      categorySlugs: ["motorcycle-helmets", "full-face-helmets", "smk-typhoon-full-face-touring-helmets"],
      hiddenCategorySlugs: ["helmets-between-rs-5000-6000"],
      dbCategories: helmetTree,
      effectivePrice: 5500,
    });
    const bySlug = new Map(dynamicEntries.map((e) => [e.slug, e]));
    expect(bySlug.get("motorcycle-helmets")?.status).toBe("visible");
    expect(bySlug.get("full-face-helmets")?.status).toBe("visible");
    expect(bySlug.get("helmets-between-rs-5000-6000")?.source).toBe("price_rule");
    expect(bySlug.get("helmets-between-rs-5000-6000")?.status).toBe("hidden_by_admin");
    expect(bySlug.get("helmets-between-rs-6000-10000")).toBeUndefined();

    // Manual assignment keeps source="additional" even if price changes outside the range
    const manualEntries = computeStorefrontCategoryVisibility({
      productName: "Axor X Altor Apex Smart Bluetooth Helmet",
      categoryId: "motorcycle-helmets",
      categorySlugs: ["motorcycle-helmets", "full-face-helmets", "helmets-between-rs-5000-6000"],
      hiddenCategorySlugs: [],
      dbCategories: helmetTree,
      effectivePrice: 7910,
    });
    const manualBySlug = new Map(manualEntries.map((e) => [e.slug, e]));
    expect(manualBySlug.get("helmets-between-rs-5000-6000")?.source).toBe("additional");
    expect(manualBySlug.get("helmets-between-rs-6000-10000")?.source).toBe("price_rule");

    // Panel renders Via Price Rule badge + price reason
    useProductFormContextMock.mockReturnValue({
      mode: "edit",
      name: "SMK Typhoon RD1 Matt Helmet",
      categoryId: "motorcycle-helmets",
      categorySlugs: ["motorcycle-helmets", "full-face-helmets", "smk-typhoon-full-face-touring-helmets"],
      hiddenCategorySlugs: [],
      setHiddenCategorySlugs: vi.fn(),
      updateHiddenCategorySlugs: vi.fn(),
      isSavingCategoryVisibility: false,
      categoryTree: helmetTree,
      status: "published",
      visibility: "Catalog, Search",
      basePrice: 5500,
      specialPrice: "",
      specialPriceFromDate: "",
      specialPriceToDate: "",
    });
    render(<StorefrontCategoryVisibilityPanel />);
    fireEvent.click(screen.getByRole("button", { name: /Storefront Category Visibility/i }));
    expect(screen.getByText(/Via Price Rule/i)).toBeDefined();
    expect(screen.getByText(/Helmets Between Rs\.5000-6000/i)).toBeDefined();
    expect(screen.getByText(/Included dynamically via price range rule/i)).toBeDefined();
  });

  it("shows Axor X-Cross Off Road & Motocross Helmets as visible while keeping Off-Road / Motocross Gear auto-blocked", () => {
    const xCrossTree = [
      {
        _id: "id-helmets",
        name: "Motorcycle Helmets",
        slug: "motorcycle-helmets",
        includeInMenu: true,
        children: [
          {
            _id: "id-off-road-helmets",
            name: "Off Road Helmets",
            slug: "off-road-helmets",
            includeInMenu: true,
            children: [
              {
                _id: "id-x-cross",
                name: "Axor X-Cross Off Road & Motocross Helmets",
                slug: "axor-x-cross-off-road-motocross-helmets",
                includeInMenu: false,
                children: [],
              },
            ],
          },
        ],
      },
      {
        _id: "id-rg",
        name: "Riding Gear",
        slug: "riding-gear",
        includeInMenu: true,
        children: [
          {
            _id: "id-mx-gear",
            name: "Off-Road / Motocross Gear",
            slug: "off-road-motocross-riding-gear",
            includeInMenu: true,
            children: [],
          },
        ],
      },
    ];

    const entries = computeStorefrontCategoryVisibility({
      productName: "Axor X-Cross Dual Visor SC Dual Sport Matt Helmet",
      categoryId: "motorcycle-helmets",
      categorySlugs: [
        "motorcycle-helmets",
        "off-road-helmets",
        "axor-x-cross-off-road-motocross-helmets",
        "off-road-motocross-riding-gear",
      ],
      hiddenCategorySlugs: [],
      dbCategories: xCrossTree,
    });

    const bySlug = new Map(entries.map((e) => [e.slug, e]));
    expect(bySlug.get("motorcycle-helmets")?.status).toBe("visible");
    expect(bySlug.get("off-road-helmets")?.status).toBe("visible");
    expect(bySlug.get("axor-x-cross-off-road-motocross-helmets")?.status).toBe("visible");
    expect(bySlug.get("axor-x-cross-off-road-motocross-helmets")?.source).toBe("additional");
    expect(bySlug.get("off-road-motocross-riding-gear")?.status).toBe("auto_blocked");
    expect(bySlug.get("riding-gear")?.status).toBe("auto_blocked");
  });

  it("lets Admin override auto-blocked categories with Show anyway and Restore guard while keeping Hide from page authoritative", () => {
    const xCrossTree = [
      {
        _id: "id-helmets",
        name: "Motorcycle Helmets",
        slug: "motorcycle-helmets",
        includeInMenu: true,
        children: [
          {
            _id: "id-off-road-helmets",
            name: "Off Road Helmets",
            slug: "off-road-helmets",
            includeInMenu: true,
            children: [],
          },
        ],
      },
      {
        _id: "id-rg",
        name: "Riding Gear",
        slug: "riding-gear",
        includeInMenu: true,
        children: [
          {
            _id: "id-mx-gear",
            name: "Off-Road / Motocross Gear",
            slug: "off-road-motocross-riding-gear",
            includeInMenu: true,
            children: [],
          },
        ],
      },
    ];

    // Hidden beats forced if both contain the same slug
    const bothEntries = computeStorefrontCategoryVisibility({
      productName: "Axor X-Cross Dual Visor SC Dual Sport Matt Helmet",
      categoryId: "motorcycle-helmets",
      categorySlugs: ["motorcycle-helmets", "off-road-motocross-riding-gear"],
      hiddenCategorySlugs: ["off-road-motocross-riding-gear"],
      forcedCategorySlugs: ["off-road-motocross-riding-gear"],
      dbCategories: xCrossTree,
    });
    const bothBySlug = new Map(bothEntries.map((e) => [e.slug, e]));
    expect(bothBySlug.get("off-road-motocross-riding-gear")?.status).toBe("hidden_by_admin");

    // Interactive panel test: Show anyway -> Guard Overridden -> Restore guard -> Hide from page
    let hiddenState: string[] = [];
    let forcedState: string[] = [];
    const updateCategoryVisibilityOverrides = vi.fn(
      async (next: { hiddenCategorySlugs?: string[]; forcedCategorySlugs?: string[] }) => {
        if (next.hiddenCategorySlugs !== undefined) hiddenState = next.hiddenCategorySlugs;
        if (next.forcedCategorySlugs !== undefined) forcedState = next.forcedCategorySlugs;
      }
    );

    const buildCtx = () => ({
      mode: "edit",
      name: "Axor X-Cross Dual Visor SC Dual Sport Matt Helmet",
      categoryId: "motorcycle-helmets",
      categorySlugs: ["motorcycle-helmets", "off-road-helmets", "off-road-motocross-riding-gear"],
      hiddenCategorySlugs: hiddenState,
      setHiddenCategorySlugs: vi.fn(),
      forcedCategorySlugs: forcedState,
      setForcedCategorySlugs: vi.fn(),
      updateCategoryVisibilityOverrides,
      isSavingCategoryVisibility: false,
      categoryTree: xCrossTree,
      status: "published",
      visibility: "Catalog, Search",
    });

    useProductFormContextMock.mockReturnValue(buildCtx());
    const { rerender } = render(<StorefrontCategoryVisibilityPanel />);
    fireEvent.click(screen.getByRole("button", { name: /Storefront Category Visibility/i }));

    // Both Off-Road / Motocross Gear and Riding Gear offer "Show anyway"
    const showAnywayButtons = screen.getAllByRole("button", { name: /Show anyway/i });
    expect(showAnywayButtons.length).toBe(2);
    fireEvent.click(showAnywayButtons[0]);

    expect(updateCategoryVisibilityOverrides).toHaveBeenCalledWith(
      { forcedCategorySlugs: ["off-road-motocross-riding-gear"] },
      expect.stringContaining("Off-Road / Motocross Gear")
    );

    useProductFormContextMock.mockReturnValue(buildCtx());
    rerender(<StorefrontCategoryVisibilityPanel />);
    expect(screen.getByText(/Guard Overridden/i)).toBeDefined();
    expect(screen.getByText(/1 forced/i)).toBeDefined();

    // Restore guard puts it back into auto-blocked
    fireEvent.click(screen.getByRole("button", { name: /Restore guard/i }));
    expect(updateCategoryVisibilityOverrides).toHaveBeenLastCalledWith(
      { forcedCategorySlugs: [] },
      expect.stringContaining("Auto-guard restored")
    );

    // Re-force and then click "Hide from page" on the forced row: atomically sets hidden and removes forced
    forcedState = ["off-road-motocross-riding-gear"];
    useProductFormContextMock.mockReturnValue(buildCtx());
    rerender(<StorefrontCategoryVisibilityPanel />);
    const hideButtons = screen.getAllByRole("button", { name: /Hide from page/i });
    // Order inside visible: Motorcycle Helmets [0], Off Road Helmets [1], Off-Road / Motocross Gear [2]
    fireEvent.click(hideButtons[2]);
    expect(updateCategoryVisibilityOverrides).toHaveBeenLastCalledWith(
      {
        hiddenCategorySlugs: ["off-road-motocross-riding-gear"],
        forcedCategorySlugs: [],
      },
      expect.stringContaining("Hidden from")
    );
  });

  it("does NOT show full-face price-SEO categories (e.g. helmets-between-rs-6000-10000) as LIVE ON PAGE for off-road helmets", () => {
    const helmetTree = [
      {
        _id: "id-helmets",
        name: "Motorcycle Helmets",
        slug: "motorcycle-helmets",
        includeInMenu: true,
        children: [
          {
            _id: "id-ff",
            name: "Full Face Helmets",
            slug: "full-face-helmets",
            includeInMenu: true,
            children: [
              {
                _id: "id-6000-10000",
                name: "Helmets Between Rs.6000-10000",
                slug: "helmets-between-rs-6000-10000",
                includeInMenu: false,
                children: [],
              },
              {
                _id: "id-stellar",
                name: "SMK Stellar",
                slug: "buy-smk-stellar-helmets-online",
                includeInMenu: false,
                children: [],
              },
            ],
          },
          {
            _id: "id-or",
            name: "Off Road Helmets",
            slug: "off-road-helmets",
            includeInMenu: true,
            children: [
              {
                _id: "id-xcross",
                name: "Axor X-Cross Off Road & Motocross Helmets",
                slug: "axor-x-cross-off-road-motocross-helmets",
                includeInMenu: false,
                children: [],
              },
            ],
          },
        ],
      },
    ];

    // Off-road helmet priced at ₹7,500 must NOT falsely appear on /full-face-helmets/helmets-between-rs-6000-10000
    const offRoadEntries = computeStorefrontCategoryVisibility({
      productName: "Axor X-Cross Dual Visor SC Dual Sport Matt Helmet",
      categoryId: "motorcycle-helmets",
      categorySlugs: [
        "motorcycle-helmets",
        "off-road-helmets",
        "axor-x-cross-off-road-motocross-helmets",
      ],
      hiddenCategorySlugs: [],
      dbCategories: helmetTree,
      effectivePrice: 7500,
    });
    const offRoadBySlug = new Map(offRoadEntries.map((e) => [e.slug, e]));
    expect(offRoadBySlug.get("axor-x-cross-off-road-motocross-helmets")?.status).toBe("visible");
    expect(offRoadBySlug.get("helmets-between-rs-6000-10000")).toBeUndefined();

    // Full-face helmet priced at ₹7,500 DOES appear on /full-face-helmets/helmets-between-rs-6000-10000
    const ffEntries = computeStorefrontCategoryVisibility({
      productName: "SMK Stellar Full Face Helmet",
      categoryId: "motorcycle-helmets",
      categorySlugs: ["motorcycle-helmets", "full-face-helmets", "buy-smk-stellar-helmets-online"],
      hiddenCategorySlugs: [],
      dbCategories: helmetTree,
      effectivePrice: 7500,
    });
    const ffBySlug = new Map(ffEntries.map((e) => [e.slug, e]));
    expect(ffBySlug.get("helmets-between-rs-6000-10000")?.status).toBe("visible");
    expect(ffBySlug.get("helmets-between-rs-6000-10000")?.source).toBe("price_rule");

    // Hiding the direct L1 parent (`full-face-helmets`) hides inherited L2 child too
    const hiddenParentEntries = computeStorefrontCategoryVisibility({
      productName: "SMK Stellar Full Face Helmet",
      categoryId: "motorcycle-helmets",
      categorySlugs: ["motorcycle-helmets", "full-face-helmets", "buy-smk-stellar-helmets-online"],
      hiddenCategorySlugs: ["full-face-helmets"],
      dbCategories: helmetTree,
      effectivePrice: 7500,
    });
    const hiddenParentBySlug = new Map(hiddenParentEntries.map((e) => [e.slug, e]));
    expect(hiddenParentBySlug.get("full-face-helmets")?.status).toBe("hidden_by_admin");
    expect(hiddenParentBySlug.get("buy-smk-stellar-helmets-online")?.status).toBe(
      "hidden_by_admin"
    );
    expect(hiddenParentBySlug.get("buy-smk-stellar-helmets-online")?.hiddenByParentSlug).toBe(
      "full-face-helmets"
    );
    expect(hiddenParentBySlug.get("helmets-between-rs-6000-10000")).toBeUndefined();

    // Clicking "Unhide parent" on the parent-hidden L2 row actually removes the parent slug
    const updateCategoryVisibilityOverrides = vi.fn().mockResolvedValue(undefined);
    useProductFormContextMock.mockReturnValue({
      mode: "edit",
      name: "SMK Stellar Full Face Helmet",
      categoryId: "motorcycle-helmets",
      categorySlugs: ["motorcycle-helmets", "full-face-helmets", "buy-smk-stellar-helmets-online"],
      hiddenCategorySlugs: ["full-face-helmets"],
      setHiddenCategorySlugs: vi.fn(),
      forcedCategorySlugs: [],
      setForcedCategorySlugs: vi.fn(),
      updateCategoryVisibilityOverrides,
      isSavingCategoryVisibility: false,
      categoryTree: helmetTree,
      status: "published",
      visibility: "Catalog, Search",
      basePrice: 7500,
    });
    render(<StorefrontCategoryVisibilityPanel />);
    fireEvent.click(screen.getByRole("button", { name: /Storefront Category Visibility/i }));
    fireEvent.click(screen.getByRole("button", { name: /Unhide parent/i }));
    expect(updateCategoryVisibilityOverrides).toHaveBeenCalledWith(
      { hiddenCategorySlugs: [] },
      expect.stringContaining("full-face-helmets")
    );
  });
});
