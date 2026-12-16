import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mockApiGet = vi.fn();

vi.mock("next/image", () => ({
  default: ({ fill: _fill, unoptimized: _unoptimized, priority: _priority, ...props }: any) => (
    <img {...props} alt={props.alt || ""} />
  ),
}));

vi.mock("@/core/api/client", () => ({
  apiClient: {
    get: (...args: any[]) => mockApiGet(...args),
  },
}));

import { OrderItemGalleryModal } from "../OrderItemGalleryModal";

describe("OrderItemGalleryModal — Image Fallback & InStockOnly=false", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("queries /products/by-skus with inStockOnly=false and falls back across broken URLs to valid product image", async () => {
    mockApiGet.mockResolvedValueOnce({
      data: {
        data: [
          {
            _id: "6af181778ce2a255f3ce729f",
            name: "NGK Iridium Spark Plug - CR9EIX",
            sku: "CR9EIX",
            slug: "ngk-iridium-spark-plug-cr9eix",
            brand: "NGK Spark Plugs",
            qty: 48,
            stockStatus: 1,
            images: [
              { url: "https://cdn.example.com/broken-primary.jpg" },
              { url: "https://cdn.example.com/valid-spark-plug.jpg" },
            ],
          },
        ],
      },
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <OrderItemGalleryModal
          item={{
            productId: "6af181778ce2a255f3ce729f",
            variantId: "6af181778ce2a255f3ce729f",
            name: "NGK Iridium Spark Plug - CR9EIX",
            sku: "CR9EIX",
            quantity: 4,
            unitPrice: 816,
            image: "",
          }}
          onClose={vi.fn()}
        />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(mockApiGet).toHaveBeenCalledWith("/products/by-skus?skus=CR9EIX&inStockOnly=false");
    });

    await waitFor(() => {
      const heroImg = screen.getByRole("img", { name: "NGK Iridium Spark Plug - CR9EIX" });
      expect(heroImg.getAttribute("src")).toBe("https://cdn.example.com/broken-primary.jpg");
    });

    const heroImg = screen.getByRole("img", { name: "NGK Iridium Spark Plug - CR9EIX" });
    expect(heroImg.getAttribute("referrerpolicy") || heroImg.getAttribute("referrerPolicy")).toBe("no-referrer");

    // Simulate failed primary image -> CartItemImage advances cleanly to second gallery image
    fireEvent.error(heroImg);
    expect(heroImg.getAttribute("src")).toBe("https://cdn.example.com/valid-spark-plug.jpg");
  });
});
