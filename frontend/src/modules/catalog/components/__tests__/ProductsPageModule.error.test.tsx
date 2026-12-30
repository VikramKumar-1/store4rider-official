import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const { refetchMock, useProductsMock } = vi.hoisted(() => ({
  refetchMock: vi.fn(),
  useProductsMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("gender=Men"),
  useParams: () => ({ categorySlug: ["motorcycle-helmets"] }),
  usePathname: () => "/motorcycle-helmets",
}));

vi.mock("@/core/hooks/useProducts", () => ({
  useProducts: (...args: any[]) => useProductsMock(...args),
  usePrefetchProducts: () => vi.fn(),
}));

vi.mock("@/core/hooks/useCategories", () => ({
  useCategoryTree: () => ({ data: [] }),
}));

vi.mock("@/core/hooks/useBrands", () => ({
  useBrand: () => ({ data: null }),
}));

vi.mock("@/core/utils/analytics", () => ({
  resolveCatalogContentId: (p: any) => String(p?._id || ""),
  trackSearch: vi.fn(),
  trackViewCategory: vi.fn(),
}));

vi.mock("@/modules/catalog", () => ({
  CatalogModule: ({ products, hasError, onRetry }: any) => (
    <div data-testid="catalog-shell">
      <div data-testid="product-count">{products.length}</div>
      {hasError && (
        <div data-testid="error-state">
          <button type="button" onClick={onRetry}>
            Retry
          </button>
        </div>
      )}
    </div>
  ),
}));

import { ProductsPageModule } from "../ProductsPageModule";

describe("ProductsPageModule error resilience (UI-04 / UI-05 / UI-06 / BUG-UI-002)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("keeps catalog shell mounted with Retry callback when a filter or fetch fails instead of blank white error div", () => {
    useProductsMock.mockReturnValue({
      data: undefined,
      isLoading: false,
      isFetching: false,
      error: new Error("Request failed"),
      refetch: refetchMock,
    });

    render(<ProductsPageModule />);

    expect(screen.getByTestId("catalog-shell")).toBeInTheDocument();
    expect(screen.queryByText("Failed to load products")).not.toBeInTheDocument();
    expect(screen.getByTestId("error-state")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(refetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps existing SSR/loaded products visible when a background refetch errors", () => {
    useProductsMock.mockReturnValue({
      data: {
        items: [
          {
            _id: "h-1",
            name: "Axor Apex Helmet",
            slug: "axor-apex-helmet",
            basePrice: 4999,
            images: [],
            variants: [],
          },
        ],
        totalCount: 1,
      },
      isLoading: false,
      isFetching: false,
      error: new Error("Transient 503"),
      refetch: refetchMock,
    });

    render(<ProductsPageModule />);

    expect(screen.getByTestId("catalog-shell")).toBeInTheDocument();
    expect(screen.getByTestId("product-count").textContent).toBe("1");
    expect(screen.getByTestId("error-state")).toBeInTheDocument();
  });
});
