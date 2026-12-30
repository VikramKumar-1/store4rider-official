import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, within, fireEvent, waitFor } from "@testing-library/react";

const mockProducts = [
  {
    _id: "p1",
    name: "OOS Published Kit",
    slug: "oos-published-kit",
    sku: "KIT-OOS-1",
    basePrice: 2500,
    status: "published",
    stockStatus: 0,
    qty: 0,
    allowBackorders: false,
    productType: "simple",
    images: [],
    variants: [],
  },
  {
    _id: "p2",
    name: "Draft In-Stock Kit",
    slug: "draft-in-stock-kit",
    sku: "KIT-DFT-1",
    basePrice: 3100,
    status: "draft",
    stockStatus: 1,
    qty: 7,
    allowBackorders: false,
    productType: "simple",
    images: [],
    variants: [],
  },
  {
    _id: "p3",
    name: "Backorder Kit",
    slug: "backorder-kit",
    sku: "KIT-BKO-1",
    basePrice: 4200,
    status: "published",
    stockStatus: 0,
    qty: 0,
    allowBackorders: true,
    productType: "simple",
    images: [],
    variants: [],
  },
  {
    _id: "p4",
    name: "Stale Parent Flag Configurable Kit",
    slug: "stale-parent-flag-kit",
    sku: "KIT-CFG-1",
    basePrice: 5200,
    status: "published",
    stockStatus: 0,
    qty: 0,
    allowBackorders: false,
    productType: "configurable",
    images: [],
    variants: [
      { id: "v1", sku: "KIT-CFG-1-A", price: 5200, stock: 3 },
      { id: "v2", sku: "KIT-CFG-1-B", price: 5200, stock: 0 },
    ],
  },
];

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/core/hooks/useCategories", () => ({
  useCategoryTree: () => ({ data: [] }),
}));

vi.mock("@/core/hooks/useBrands", () => ({
  useBrands: () => ({ data: [] }),
}));

vi.mock("@/core/hooks/useProducts", () => ({
  useAdminProducts: (params: any) => {
    lastAdminProductsParams = params;
    return {
      data: {
        items: mockProducts,
        totalCount: mockProducts.length,
        page: params?.page || 1,
        limit: params?.limit || 20,
        totalPages: 1,
      },
      isLoading: false,
      isFetching: false,
    };
  },
  useDeleteProduct: () => ({ mutate: vi.fn() }),
}));

vi.mock("@/core/api/client", () => ({
  apiClient: {
    get: vi.fn().mockResolvedValue({ data: { data: { exists: false } } }),
    post: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock("../components/AdminProductThumbnail", () => ({
  AdminProductThumbnail: () => null,
}));

import { AdminProducts } from "../components/AdminProducts";

let lastAdminProductsParams: any = null;

describe("AdminProducts — Separate Status & Stock columns", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    lastAdminProductsParams = null;
  });

  it("renders Status and Stock separately so OOS published products never show as Disabled", () => {
    render(<AdminProducts />);

    expect(screen.getByRole("columnheader", { name: "Status" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Stock" })).toBeInTheDocument();

    // p1: published + OOS -> Enabled | Out of Stock
    const row1 = screen.getByText("OOS Published Kit").closest("tr")!;
    expect(within(row1).getByText("Enabled")).toBeInTheDocument();
    expect(within(row1).getByText("Out of Stock")).toBeInTheDocument();
    expect(within(row1).queryByText("Disabled")).not.toBeInTheDocument();

    // p2: draft + qty 7 -> Draft | In Stock
    const row2 = screen.getByText("Draft In-Stock Kit").closest("tr")!;
    expect(within(row2).getByText("Draft")).toBeInTheDocument();
    expect(within(row2).getByText("In Stock")).toBeInTheDocument();
    expect(within(row2).getByText("7 qty")).toBeInTheDocument();

    // p3: allowBackorders -> Enabled | Backorder
    const row3 = screen.getByText("Backorder Kit").closest("tr")!;
    expect(within(row3).getByText("Enabled")).toBeInTheDocument();
    expect(within(row3).getByText("Backorder")).toBeInTheDocument();

    // p4: configurable with in-stock variant & stale parent stockStatus=0 -> Enabled | In Stock | Parent flag: OOS
    const row4 = screen.getByText("Stale Parent Flag Configurable Kit").closest("tr")!;
    expect(within(row4).getByText("Enabled")).toBeInTheDocument();
    expect(within(row4).getByText("In Stock")).toBeInTheDocument();
    expect(within(row4).getByText("3 qty (1/2 var.)")).toBeInTheDocument();
    expect(within(row4).getByText("Parent flag: OOS")).toBeInTheDocument();
  });

  it("persists applied filters across unmount/remount until manually reset", async () => {
    const firstRender = render(<AdminProducts />);

    // Open filter panel, set SKU filter, and apply
    fireEvent.click(screen.getByRole("button", { name: /Filters/i }));
    const skuInput = screen.getByPlaceholderText("e.g. MTSBSND");
    fireEvent.change(skuInput, { target: { value: "HXRC-452NF" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply Filters" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Filters \(Active\)/i })).toBeInTheDocument();
      expect(lastAdminProductsParams?.sku).toBe("HXRC-452NF");
    });

    // Simulate opening a product edit page and returning to /admin/products
    firstRender.unmount();
    lastAdminProductsParams = null;

    render(<AdminProducts />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Filters \(Active\)/i })).toBeInTheDocument();
      expect(screen.getByPlaceholderText("e.g. MTSBSND")).toHaveValue("HXRC-452NF");
      expect(lastAdminProductsParams?.sku).toBe("HXRC-452NF");
    });

    // Manual Reset clears filters and keeps them cleared on next mount
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /Filters \(Active\)/i })).not.toBeInTheDocument();
      expect(screen.getByPlaceholderText("e.g. MTSBSND")).toHaveValue("");
      expect(lastAdminProductsParams?.sku).toBeUndefined();
    });
  });

  it("displays variant price range, active special price (ignoring expired dates), and matched-variant badge on price filter (RO-088 / BUG-ADMIN-002)", async () => {
    const originalItems = [...mockProducts];
    mockProducts.length = 0;
    mockProducts.push(
      {
        _id: "vp1",
        name: "BOBO BM4 Multi-Price",
        slug: "bobo-bm4",
        sku: "BOBO-BM4",
        basePrice: 1299,
        status: "published",
        stockStatus: 1,
        qty: 5,
        allowBackorders: false,
        productType: "configurable",
        images: [],
        variants: [
          { id: "v1", sku: "BOBO-BM4-S", price: 1299, stock: 2 },
          { id: "v2", sku: "BOBO-BM4-L", price: 2499, stock: 3 },
        ],
      } as any,
      {
        _id: "ep1",
        name: "Expired Sale Helmet",
        slug: "expired-sale-helmet",
        sku: "EXP-H-1",
        basePrice: 4000,
        specialPrice: 1500,
        specialPriceToDate: "2020-01-01T00:00:00.000Z",
        status: "published",
        stockStatus: 1,
        qty: 4,
        allowBackorders: false,
        productType: "simple",
        images: [],
        variants: [],
      } as any
    );

    try {
      render(<AdminProducts />);

      const boboRow = screen.getByText("BOBO BM4 Multi-Price").closest("tr")!;
      expect(within(boboRow).getByText("₹1,299 – ₹2,499")).toBeInTheDocument();

      const expRow = screen.getByText("Expired Sale Helmet").closest("tr")!;
      expect(within(expRow).getByText("₹4,000")).toBeInTheDocument();
      expect(within(expRow).queryByText("₹1,500")).not.toBeInTheDocument();

      // Apply ₹2000–₹3000 price filter -> shows matched variant hint
      fireEvent.click(screen.getByRole("button", { name: /Filters/i }));
      fireEvent.change(screen.getByPlaceholderText("Min price"), { target: { value: "2000" } });
      fireEvent.change(screen.getByPlaceholderText("Max price"), { target: { value: "3000" } });
      fireEvent.click(screen.getByRole("button", { name: "Apply Filters" }));

      await waitFor(() => {
        expect(within(boboRow).getByText(/Variant in range: ₹2,499/)).toBeInTheDocument();
      });

      // Reversed bounds validation (Price From > Price To) must reject instead of querying
      const { toast } = await import("sonner");
      fireEvent.change(screen.getByPlaceholderText("Min price"), { target: { value: "3000" } });
      fireEvent.change(screen.getByPlaceholderText("Max price"), { target: { value: "2000" } });
      fireEvent.click(screen.getByRole("button", { name: "Apply Filters" }));
      expect(toast.error).toHaveBeenCalledWith("Price From cannot be greater than Price To.");
    } finally {
      mockProducts.length = 0;
      mockProducts.push(...originalItems);
    }
  });
});
