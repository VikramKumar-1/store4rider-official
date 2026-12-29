import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NavDesktopLinks } from "../NavDesktopLinks";
import { DEFAULT_NAV_ITEMS } from "../nav.constants";
import { resolveStorefrontNavItems } from "../navOverlay.utils";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ prefetch: vi.fn(), push: vi.fn() }),
}));

vi.mock("next/link", () => ({
  default: ({ children, href, prefetch: _prefetch, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("next/image", () => ({
  default: ({ fill: _fill, unoptimized: _unoptimized, ...props }: any) => (
    <img {...props} alt={props.alt || ""} />
  ),
}));

describe("NavDesktopLinks — No 1-Second Hidden Item Flash During DB Sync", () => {
  it("renders skeleton placeholders instead of deleted/hidden template items while isCategoriesSyncing=true, then renders settled items cleanly", () => {
    const initialItems = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, undefined, undefined);

    const { rerender } = render(
      <NavDesktopLinks
        items={initialItems}
        isLight={true}
        hoveredNavId="helmets"
        hoveredMenuId="helmets"
        isCategoriesSyncing={true}
        isBrandsSyncing={true}
        onNavEnter={vi.fn()}
        onNavLeave={vi.fn()}
      />
    );

    // Must NOT flash soft-deleted Helmet Cleaners or unverified links before DB responds
    expect(screen.getAllByTestId("nav-submenu-skeleton").length).toBeGreaterThan(0);
    expect(screen.queryByText("Helmet Cleaners")).toBeNull();
    expect(screen.queryByText("Full Face Helmets")).toBeNull();

    // Once DB category tree finishes loading (Helmet Cleaners deleted), settled items render accurately
    const settledItems = resolveStorefrontNavItems(
      DEFAULT_NAV_ITEMS,
      [],
      [{ _id: "del-hc", name: "Helmet Cleaners", slug: "helmet-cleaners", isDeleted: true }]
    );

    rerender(
      <NavDesktopLinks
        items={settledItems}
        isLight={true}
        hoveredNavId="helmets"
        hoveredMenuId="helmets"
        isCategoriesSyncing={false}
        isBrandsSyncing={false}
        onNavEnter={vi.fn()}
        onNavLeave={vi.fn()}
      />
    );

    expect(screen.queryAllByTestId("nav-submenu-skeleton")).toHaveLength(0);
    expect(screen.getAllByText("Full Face Helmets").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("Helmet Cleaners")).toBeNull();
  });

  it("renders static Guides immediately even while categories/brands are syncing", () => {
    const initialItems = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, undefined, undefined);

    render(
      <NavDesktopLinks
        items={initialItems}
        isLight={true}
        hoveredNavId="guides"
        hoveredMenuId="guides"
        isCategoriesSyncing={true}
        isBrandsSyncing={true}
        onNavEnter={vi.fn()}
        onNavLeave={vi.fn()}
      />
    );

    expect(screen.queryAllByTestId("nav-submenu-skeleton")).toHaveLength(0);
    expect(screen.getByText("Choosing correct Riding Gear")).toBeDefined();
  });

  it("skips DB skeletons for custom slots while preserving original NavDesktopLinks positioning", () => {
    const reorderedItems = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, [], [], {
      items: [
        { id: "guides", isVisible: true, sortOrder: 1 },
        {
          id: "custom-merch",
          isCustom: true,
          isVisible: true,
          sortOrder: 2,
          label: "Merch",
          href: "/merch",
          megaMenuGroups: [
            {
              group: "",
              isVisible: true,
              items: [{ label: "T-Shirts", href: "/merch/t-shirts", isVisible: true }],
            },
          ],
        },
        { id: "helmets", isVisible: true, sortOrder: 3 },
      ],
    });

    render(
      <NavDesktopLinks
        items={reorderedItems}
        isLight={true}
        hoveredNavId="custom-merch"
        hoveredMenuId="custom-merch"
        isCategoriesSyncing={true}
        isBrandsSyncing={true}
        onNavEnter={vi.fn()}
        onNavLeave={vi.fn()}
      />
    );
    expect(screen.queryAllByTestId("nav-submenu-skeleton")).toHaveLength(0);
    expect(screen.getByText("T-Shirts")).toBeDefined();
  });

  it("keeps original relative pill bar and centers Shop By Brand when Guides is hidden", () => {
    const itemsWithoutGuides = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, undefined, [], {
      items: [{ id: "guides", isVisible: false }],
    });

    const { container } = render(
      <NavDesktopLinks
        items={itemsWithoutGuides}
        isLight={false}
        hoveredNavId="shop-by-brand"
        hoveredMenuId="shop-by-brand"
        isCategoriesSyncing={false}
        isBrandsSyncing={false}
        onNavEnter={vi.fn()}
        onNavLeave={vi.fn()}
      />
    );

    const pillBar = container.querySelector(".backdrop-blur-md");
    expect(pillBar?.className).toContain("relative");
    expect(container.querySelector(".left-1\\/2")).not.toBeNull();
    expect(container.querySelector(".right-0")).toBeNull();
  });

  it("enables slightly compact spacing and keeps dropdown arrows on submenu items when 10+ items are visible", () => {
    const tenItems = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, undefined, [], {
      items: [
        {
          id: "custom-merch",
          isCustom: true,
          isVisible: true,
          sortOrder: 10,
          label: "Merchandise",
          href: "/merchandise",
          megaMenuGroups: [
            {
              group: "",
              isVisible: true,
              items: [{ label: "T-Shirts", href: "/merchandise/t-shirts", isVisible: true }],
            },
          ],
        },
      ],
    });
    expect(tenItems.length).toBeGreaterThanOrEqual(10);

    const { container, rerender } = render(
      <NavDesktopLinks
        items={tenItems}
        isLight={false}
        hoveredNavId={null}
        hoveredMenuId={null}
        isCategoriesSyncing={false}
        isBrandsSyncing={false}
        onNavEnter={vi.fn()}
        onNavLeave={vi.fn()}
      />
    );
    expect(container.querySelector(".backdrop-blur-md")?.className).toContain("relative");
    const expectedDropdownCount = tenItems.filter((i) => i.hasDropdown).length;
    expect(container.querySelectorAll("svg")).toHaveLength(expectedDropdownCount);
    expect(container.querySelector("a")?.className).toContain("2xl:text-[10.5px]");

    // Back to 9 items -> original spacing restored
    rerender(
      <NavDesktopLinks
        items={DEFAULT_NAV_ITEMS}
        isLight={false}
        hoveredNavId={null}
        hoveredMenuId={null}
        isCategoriesSyncing={false}
        isBrandsSyncing={false}
        onNavEnter={vi.fn()}
        onNavLeave={vi.fn()}
      />
    );
    expect(container.querySelectorAll("svg").length).toBe(
      DEFAULT_NAV_ITEMS.filter((i) => i.hasDropdown).length
    );
    expect(container.querySelector("a")?.className).toContain("2xl:text-[11px]");
  });

  it("uses GPU-friendly rounded-full hover pills without transition-all on links or mega-menu container", () => {
    const { container } = render(
      <NavDesktopLinks
        items={DEFAULT_NAV_ITEMS}
        isLight={true}
        hoveredNavId="helmets"
        hoveredMenuId="helmets"
        isCategoriesSyncing={false}
        isBrandsSyncing={false}
        onNavEnter={vi.fn()}
        onNavLeave={vi.fn()}
      />
    );

    const firstLink = container.querySelector("a");
    expect(firstLink?.className).toContain("rounded-full");
    expect(firstLink?.className).not.toContain("transition-all");
    const megaCard = container.querySelector(".animate-mega-menu");
    expect(megaCard?.className).toContain("rounded-[20px]");
  });

  it("keeps nested Shop by Budget collapsed by default and opens compactly below Full Face Helmets on hover/click", () => {
    const items = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, [], []);

    render(
      <NavDesktopLinks
        items={items}
        isLight={true}
        hoveredNavId="helmets"
        hoveredMenuId="helmets"
        isCategoriesSyncing={false}
        isBrandsSyncing={false}
        onNavEnter={vi.fn()}
        onNavLeave={vi.fn()}
      />
    );

    // Closed by default when Helmets dropdown opens
    expect(screen.queryByTestId("nav-nested-submenu-panel")).toBeNull();
    expect(screen.queryByText("Shop by Budget")).toBeNull();

    // Hovering Full Face Helmets expands Shop by Budget compactly underneath it
    const fullFaceLink = screen.getByText("Full Face Helmets");
    fireEvent.mouseEnter(fullFaceLink.closest("li")!);

    const panel = screen.getByTestId("nav-nested-submenu-panel");
    expect(panel).toBeDefined();
    expect(screen.getByText("Shop by Budget")).toBeDefined();
    expect(screen.getByText("Best helmets under Rs.5000")).toBeDefined();
    expect(screen.getByText("Helmets Between Rs.5000-6000")).toBeDefined();
    expect(screen.getByText("Helmets Between Rs.6000-10000")).toBeDefined();
    expect(screen.getByText("Premium Full Face Helmets")).toBeDefined();

    // Leaving Full Face Helmets closes it again
    fireEvent.mouseLeave(fullFaceLink.closest("li")!);
    expect(screen.queryByTestId("nav-nested-submenu-panel")).toBeNull();
  });

  it("keeps a Shop by Budget nested link visible inside Riding Pants even when its href matches the groupHref", () => {
    const items = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, [], [], {
      items: [
        {
          id: "riding-gear",
          isCustom: false,
          isVisible: true,
          sortOrder: 2,
          megaMenuGroups: [
            {
              group: "Riding Pants",
              groupHref: "/riding-gear/riding-pants",
              isVisible: true,
              sortOrder: 1,
              items: [
                {
                  label: "Shop by Budget",
                  href: "/riding-gear/riding-pants",
                  isVisible: true,
                  sortOrder: 1,
                  subGroups: [
                    {
                      group: "",
                      isVisible: true,
                      sortOrder: 1,
                      items: [
                        {
                          label: "Riding Pants Below Rs.7000",
                          href: "/riding-gear/riding-pants/riding-pants-below-rs-7000",
                          isVisible: true,
                          sortOrder: 1,
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    render(
      <NavDesktopLinks
        items={items}
        isLight={true}
        hoveredNavId="riding-gear"
        hoveredMenuId="riding-gear"
        isCategoriesSyncing={false}
        isBrandsSyncing={false}
        onNavEnter={vi.fn()}
        onNavLeave={vi.fn()}
      />
    );

    const budgetLink = screen.getByText("Shop by Budget");
    expect(budgetLink).toBeDefined();
    fireEvent.mouseEnter(budgetLink.closest("li")!);
    expect(screen.getByText("Riding Pants Below Rs.7000")).toBeDefined();
  });

  it("keeps group-level Shop by Budget collapsed by default under Riding Pants and opens/closes on hover or click", () => {
    const items = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, [], [], {
      items: [
        {
          id: "riding-gear",
          isCustom: false,
          isVisible: true,
          sortOrder: 2,
          megaMenuGroups: [
            {
              group: "Riding Pants",
              groupHref: "/riding-gear/riding-pants",
              isVisible: true,
              sortOrder: 1,
              items: [
                {
                  label: "Riding Jeans",
                  href: "/riding-gear/riding-pants/riding-jeans",
                  isVisible: true,
                  sortOrder: 1,
                },
              ],
              subGroups: [
                {
                  group: "Shop by Budget",
                  isVisible: true,
                  sortOrder: 1,
                  items: [
                    {
                      label: "Budget Riding Pants",
                      href: "/riding-gear/riding-pants/riding-pants-below-rs-7000",
                      isVisible: true,
                      sortOrder: 1,
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    render(
      <NavDesktopLinks
        items={items}
        isLight={true}
        hoveredNavId="riding-gear"
        hoveredMenuId="riding-gear"
        isCategoriesSyncing={false}
        isBrandsSyncing={false}
        onNavEnter={vi.fn()}
        onNavLeave={vi.fn()}
      />
    );

    const ridingJeans = screen.getByText("Riding Jeans");
    const toggleBtn = screen.getByRole("button", { name: "Toggle Riding Pants submenu" });
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
    // Shop by Budget is hidden inside Riding Pants by default
    expect(screen.queryByTestId("nav-group-nested-submenu-panel")).toBeNull();
    expect(screen.queryByText("Shop by Budget")).toBeNull();

    // Hovering Riding Pants heading reveals Shop by Budget and its links right below Riding Pants (before Riding Jeans)
    fireEvent.mouseEnter(toggleBtn.parentElement!.parentElement!);
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");
    const panel = screen.getByTestId("nav-group-nested-submenu-panel");
    expect(panel).toBeDefined();
    expect(screen.getByText("Shop by Budget")).toBeDefined();
    expect(screen.getByText("Budget Riding Pants")).toBeDefined();
    expect(
      Boolean(panel.compareDocumentPosition(ridingJeans) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true);

    // Leaving Riding Pants closes it again
    fireEvent.mouseLeave(toggleBtn.parentElement!.parentElement!);
    expect(screen.queryByTestId("nav-group-nested-submenu-panel")).toBeNull();
    expect(screen.queryByText("Shop by Budget")).toBeNull();
  });
});
