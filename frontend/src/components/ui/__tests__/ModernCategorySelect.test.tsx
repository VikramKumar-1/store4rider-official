import { describe, it, expect, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  ModernCategorySelect,
  MultiCategorySelect,
  countAdditionalCategories,
} from "../ModernCategorySelect";

const SAMPLE_DB_CATEGORIES = [
  {
    _id: "id-helmets",
    name: "Motorcycle Helmets",
    slug: "motorcycle-helmets",
    includeInMenu: true,
    children: [
      {
        _id: "id-full-face",
        name: "Full Face Helmets",
        slug: "full-face-helmets",
        includeInMenu: true,
        children: [],
      },
      {
        _id: "id-helmet-acc",
        name: "Helmet Accessories / Helmet Visors",
        slug: "helmet-accessories",
        includeInMenu: true,
        children: [],
      },
      {
        _id: "id-helmet-acc-dup",
        name: "Helmet Accessories / Helmet Visors",
        slug: "helmet-accessories-helmet-visors",
        includeInMenu: true,
        children: [],
      },
    ],
  },
  {
    _id: "id-spares",
    name: "Bike Spare Parts Online",
    slug: "spares",
    includeInMenu: true,
    children: [],
  },
  {
    _id: "id-spares-dup",
    name: "Spares",
    slug: "bike-spares",
    includeInMenu: true,
    children: [],
  },
  {
    _id: "id-exhausts",
    name: "Bike Exhausts",
    slug: "exhausts",
    includeInMenu: true,
    children: [],
  },
  {
    _id: "id-exhausts-dup",
    name: "Exhausts",
    slug: "bike-exhausts",
    includeInMenu: true,
    children: [],
  },
  {
    _id: "id-seo-best-5000",
    name: "Best helmets under Rs.5000",
    slug: "best-helmets-under-rs-5000",
    includeInMenu: false,
    children: [],
  },
  {
    _id: "id-empty-name",
    name: "",
    slug: "broken-empty-cat",
    includeInMenu: true,
    children: [],
  },
  {
    _id: "id-test-cat",
    name: "Test Category",
    slug: "test-category",
    includeInMenu: false,
    children: [],
  },
  {
    _id: "id-root-test",
    name: "Root Test 01",
    slug: "root-test-01",
    includeInMenu: true,
    children: [],
  },
];

describe("ModernCategorySelect and MultiCategorySelect", () => {
  it("deduplicates alias and identical-name categories while hiding test and empty-name categories", () => {
    const onChange = vi.fn();
    render(
      <ModernCategorySelect
        value="id-spares"
        onChange={onChange}
        dbCategories={SAMPLE_DB_CATEGORIES}
      />
    );

    // Selected category resolved cleanly via database _id even though Spares is aliased to /bike-spares in nav
    expect(screen.getByText("Bike Spare Parts Online")).toBeDefined();

    // Open dropdown
    fireEvent.click(screen.getByRole("button"));

    // Spares, Exhausts, Helmet Accessories appear once each (not duplicated by bike-spares/bike-exhausts/helmet-visors)
    expect(screen.queryAllByRole("button", { name: /^Bike Spare Parts Online$/i }).length).toBe(1);
    expect(screen.queryAllByRole("button", { name: /^Spares$/i }).length).toBe(0);
    expect(screen.queryAllByRole("button", { name: /Exhausts/i }).length).toBe(1);
    expect(screen.queryAllByRole("button", { name: /Helmet Accessories/i }).length).toBe(1);

    // Non-duplicate SEO category remains available
    expect(screen.getByRole("button", { name: /Best helmets under Rs\.5000/i })).toBeDefined();

    // Test and empty categories are excluded
    expect(screen.queryByText(/Test Category/i)).toBeNull();
    expect(screen.queryByText(/Root Test 01/i)).toBeNull();
    expect(screen.queryByText(/broken-empty-cat/i)).toBeNull();
  });

  it("matches and toggles equivalent aliases without adding duplicate secondary slugs in MultiCategorySelect", () => {
    const onChange = vi.fn();
    render(
      <MultiCategorySelect
        values={["bike-spares"]}
        onChange={onChange}
        dbCategories={SAMPLE_DB_CATEGORIES}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Search and attach/i }));

    // Clicking the canonical Spares option removes the equivalent bike-spares entry cleanly
    fireEvent.click(screen.getByRole("button", { name: /^Bike Spare Parts Online$/i }));
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it("collapses duplicate PRIMARY aliases into a single PRIMARY badge and computes accurate additional count", () => {
    const onChange = vi.fn();
    const dbCategories = [
      {
        _id: "id-luggage",
        name: "Motorcycle Bags / Bike Luggage",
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
          {
            _id: "id-saddle-legacy",
            name: "Saddle Bags / Panniers",
            slug: "saddle-bags-for-bikes-panniers",
            includeInMenu: true,
            children: [],
          },
        ],
      },
      {
        _id: "id-touring",
        name: "Touring Gear",
        slug: "touring-gear",
        includeInMenu: true,
        children: [],
      },
    ];

    const values = [
      "id-saddle",
      "saddle-bags-bikes",
      "saddle-bags",
      "motorcycle-bags-bike-luggage",
      "touring-gear",
    ];

    expect(countAdditionalCategories(values, dbCategories, "saddle-bags-bikes")).toBe(2);

    render(
      <MultiCategorySelect
        values={values}
        onChange={onChange}
        dbCategories={dbCategories}
        primaryCategory="saddle-bags-bikes"
      />
    );

    expect(screen.queryAllByText("Primary").length).toBe(1);
    expect(screen.queryAllByText("Saddle Bags for bikes").length).toBe(1);
    expect(screen.getByText("Touring Gear")).toBeDefined();
    expect(screen.getByText("Motorcycle Bags / Bike Luggage")).toBeDefined();

    // Removing Touring Gear drops it cleanly without disturbing primary aliases
    fireEvent.click(screen.getByRole("button", { name: "Remove Touring Gear" }));
    expect(onChange).toHaveBeenCalledWith([
      "id-saddle",
      "saddle-bags-bikes",
      "saddle-bags",
      "motorcycle-bags-bike-luggage",
    ]);
  });

  it("keeps model/brand subcategories (LS2 FF800/FF320, Axor Agera) and canonical template children (Touring Pants) selectable", () => {
    const onChangePrimary = vi.fn();
    const dbCategories = [
      {
        _id: "id-helmets",
        name: "Motorcycle Helmets",
        slug: "motorcycle-helmets",
        includeInMenu: true,
        children: [
          {
            _id: "id-full-face",
            name: "Full Face Helmets",
            slug: "full-face-helmets",
            includeInMenu: true,
            children: [
              {
                _id: "id-ls2-800",
                name: "LS2 FF800 Storm II Helmets (Touring Range)",
                slug: "ls2-ff800-storm-ii-helmets-touring-range",
                parentId: "id-full-face",
                includeInMenu: false,
                children: [],
              },
            ],
          },
        ],
      },
      {
        _id: "id-ls2-320",
        name: "LS2 FF320 Stream II (Daily Rider Range)",
        slug: "ls2-ff320-stream-ii-daily-rider-range",
        includeInMenu: false,
        children: [],
      },
    ];

    render(
      <ModernCategorySelect
        value="ls2-ff800-storm-ii-helmets-touring-range"
        onChange={onChangePrimary}
        dbCategories={dbCategories}
      />
    );

    expect(screen.getByText("LS2 FF800 Storm II Helmets (Touring Range)")).toBeDefined();

    fireEvent.click(screen.getByRole("button"));
    expect(
      screen.getAllByRole("button", { name: /LS2 FF800 Storm II Helmets \(Touring Range\)/i })
        .length
    ).toBeGreaterThanOrEqual(2);
    expect(
      screen.getByRole("button", { name: /LS2 FF320 Stream II \(Daily Rider Range\)/i })
    ).toBeDefined();
    expect(screen.getByRole("button", { name: /^Full Face Helmets$/i })).toBeDefined();
    expect(screen.getByRole("button", { name: /^Touring Pants$/i })).toBeDefined();

    fireEvent.click(
      screen.getByRole("button", { name: /LS2 FF320 Stream II \(Daily Rider Range\)/i })
    );
    expect(onChangePrimary).toHaveBeenCalledWith("ls2-ff320-stream-ii-daily-rider-range");
  });

  it("does not conflate Touring Pants with Riding Pants when toggling MultiCategorySelect", () => {
    const onChange = vi.fn();
    render(
      <MultiCategorySelect
        values={["riding-pants"]}
        onChange={onChange}
        dbCategories={[]}
        primaryCategory="riding-pants"
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Search and attach/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Touring Pants$/i }));
    expect(onChange).toHaveBeenCalledWith(["riding-pants", "touring-pants"]);
  });

  it("keeps live-DB Touring Pants, boot subcategories, and distinct legacy categories selectable without collapsing chips", () => {
    const liveLikeDbCategories = [
      {
        _id: "6af1851f8ce2a255f3ce797c",
        name: "Riding Gear",
        slug: "riding-gear",
        includeInMenu: true,
        children: [
          {
            _id: "6af185228ce2a255f3ce798c",
            name: "Riding Pants",
            slug: "riding-pants",
            includeInMenu: true,
            children: [
              {
                _id: "6af185228ce2a255f3ce7990",
                name: "Touring Pants",
                slug: "touring-pants",
                includeInMenu: true,
                children: [],
              },
            ],
          },
          {
            _id: "id-jackets",
            name: "Riding Jackets",
            slug: "riding-jackets",
            includeInMenu: true,
            children: [
              {
                _id: "id-jackets-mc",
                name: "Motorcycle Riding Jackets",
                slug: "riding-jackets-motorcycle-jackets",
                includeInMenu: true,
                children: [],
              },
            ],
          },
          {
            _id: "id-boots",
            name: "Motorcycle riding boots",
            slug: "motorcycle-riding-boots",
            includeInMenu: true,
            children: [
              {
                _id: "id-short-boots",
                name: "Short biking boots",
                slug: "short-biking-boots",
                includeInMenu: true,
                children: [],
              },
              {
                _id: "id-sports-shoes",
                name: "Sports riding shoes",
                slug: "sports-riding-shoes",
                includeInMenu: true,
                children: [],
              },
            ],
          },
          {
            _id: "id-gloves",
            name: "Riding Gloves",
            slug: "riding-gloves",
            includeInMenu: true,
            children: [
              {
                _id: "id-fg",
                name: "Full Gauntlet Gloves",
                slug: "full-gauntlet-gloves",
                includeInMenu: true,
                children: [],
              },
              {
                _id: "id-fg-prem",
                name: "Premium Full Gauntlet Riding Gloves",
                slug: "premium-full-gauntlet-riding-gloves",
                includeInMenu: true,
                children: [],
              },
            ],
          },
          {
            _id: "id-protectors-armour",
            name: "Protectors & Armour",
            slug: "protectors-armour",
            includeInMenu: true,
            children: [],
          },
        ],
      },
      {
        _id: "id-accessories",
        name: "Motorcycle Accessories",
        slug: "motorcycle-accessories-online",
        includeInMenu: true,
        children: [
          {
            _id: "id-protectors",
            name: "Protectors",
            slug: "protectors",
            includeInMenu: true,
            children: [],
          },
        ],
      },
    ];

    const onMultiChange = vi.fn();
    const { rerender, unmount } = render(
      <MultiCategorySelect
        values={["riding-gear", "riding-pants"]}
        onChange={onMultiChange}
        dbCategories={liveLikeDbCategories}
        primaryCategory="riding-gear"
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Search and attach/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Touring Pants$/i }));
    expect(onMultiChange).toHaveBeenCalledWith(["riding-gear", "riding-pants", "touring-pants"]);

    // Re-render with Touring Pants attached (plus a duplicate raw entry to verify clean toggle off)
    rerender(
      <MultiCategorySelect
        values={["riding-gear", "riding-pants", "touring-pants", "touring-pants"]}
        onChange={onMultiChange}
        dbCategories={liveLikeDbCategories}
        primaryCategory="riding-gear"
      />
    );
    expect(screen.queryAllByText("Primary").length).toBe(1);
    expect(screen.getByRole("button", { name: "Remove Riding Pants" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Remove Touring Pants" })).toBeDefined();
    expect(countAdditionalCategories(["riding-gear", "riding-pants", "touring-pants"], liveLikeDbCategories, "riding-gear")).toBe(2);

    const touringBtn = screen.getByRole("button", { name: /^Touring Pants$/i });
    const touringCheckbox = touringBtn.querySelector("input[type='checkbox']") as HTMLInputElement;
    expect(touringCheckbox.checked).toBe(true);
    fireEvent.click(touringBtn);
    expect(onMultiChange).toHaveBeenLastCalledWith(["riding-gear", "riding-pants"]);

    // Boots subcategories remain distinct chips
    rerender(
      <MultiCategorySelect
        values={["motorcycle-riding-boots", "short-biking-boots", "sports-riding-shoes"]}
        onChange={onMultiChange}
        dbCategories={liveLikeDbCategories}
        primaryCategory="motorcycle-riding-boots"
      />
    );
    expect(screen.getByRole("button", { name: "Remove Short biking boots" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Remove Sports riding shoes" })).toBeDefined();
    unmount();

    // Primary picker displays Touring Pants (not Riding Pants) and exposes distinct DB categories
    const onPrimaryChange = vi.fn();
    render(
      <ModernCategorySelect
        value="touring-pants"
        onChange={onPrimaryChange}
        dbCategories={liveLikeDbCategories}
      />
    );
    const primaryTrigger = screen.getByText("Touring Pants", { selector: "span.font-semibold" });
    expect(primaryTrigger).toBeDefined();
    fireEvent.click(primaryTrigger.closest("button")!);
    expect(screen.getByRole("button", { name: /^Motorcycle Riding Jackets$/i })).toBeDefined();
    expect(screen.getByRole("button", { name: /^Premium Full Gauntlet Riding Gloves$/i })).toBeDefined();
    expect(screen.getByRole("button", { name: /^Protectors$/i })).toBeDefined();
  });
});
