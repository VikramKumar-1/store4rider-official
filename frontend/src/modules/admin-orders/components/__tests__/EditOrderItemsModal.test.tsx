import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const apiGetMock = vi.fn();
const mutateAsyncMock = vi.fn();
let currentMockProductData: any;

vi.mock("@/core/api/client", () => ({
  apiClient: {
    get: (...args: any[]) => apiGetMock(...args),
  },
}));

vi.mock("@/components/ui/CartItemImage", () => ({
  CartItemImage: ({ alt }: any) => <img alt={alt} />,
}));

vi.mock("@/core/hooks/useProducts", () => ({
  useAdminProducts: () => ({ data: { items: [] }, isFetching: false }),
}));

vi.mock("@/core/hooks/useAdminOrders", () => ({
  useAdminEditOrderItems: () => ({
    mutateAsync: mutateAsyncMock,
    isPending: false,
  }),
}));

vi.mock("@tanstack/react-query", () => ({
  useQueries: ({ queries }: any) =>
    queries.map((q: any) => {
      if (q.enabled) {
        q.queryFn();
      }
      return {
        data: currentMockProductData,
      };
    }),
}));

import { EditOrderItemsModal } from "../EditOrderItemsModal";

const makeMockProduct = (stockForM: number, statusForM: "enabled" | "disabled" = "disabled") => ({
  _id: "prod_axor_1",
  name: "Axor X Altor Apex Smart Bluetooth Helmet",
  slug: "axor-x-altor-apex",
  sku: "AXABH",
  basePrice: 7910,
  allowBackorders: false,
  variants: [
    {
      id: "v-xl",
      sku: "AXABH-XL-Matte Black",
      price: 7910,
      stock: 48,
      status: "enabled",
      attributes: { color: "Matte Black", size: "XL" },
    },
    {
      id: "v-m-blk",
      sku: "AXABH-M-Black",
      price: 7910,
      stock: stockForM,
      status: statusForM,
      attributes: { color: "Black", size: "M" },
    },
    {
      id: "v-xs-blk",
      sku: "AXABH-XS-Black",
      price: 7910,
      stock: 0,
      status: "disabled",
      attributes: { color: "Black", size: "XS" },
    },
  ],
});

describe("EditOrderItemsModal — Variant Selection & Live Stock Refresh", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiGetMock.mockResolvedValue({ data: { data: null } });
    currentMockProductData = makeMockProduct(50, "disabled");
  });

  const baseOrder: any = {
    _id: "ord_1",
    orderNumber: "S4R-1001",
    status: "confirmed",
    paymentMethod: "prepaid",
    pricing: { total: 7910, shipping: 0, couponDiscount: 0, codHandlingFee: 0 },
    items: [
      {
        productId: "prod_axor_1",
        variantId: "v-xl",
        name: "Axor X Altor Apex Smart Bluetooth Helmet",
        sku: "AXABH-XL-Matte Black",
        unitPrice: 7910,
        quantity: 1,
        slug: "axor-x-altor-apex",
      },
    ],
  };

  it("queries by productId with scope=admin and allows selecting stock > 0 variant even when status is 'disabled'", async () => {
    render(<EditOrderItemsModal order={baseOrder} isOpen={true} onClose={vi.fn()} />);

    expect(apiGetMock).toHaveBeenCalledWith("/products/prod_axor_1?scope=admin");

    const dropdownTrigger = await screen.findByRole("button", {
      name: /Color: Matte Black • Size: XL/i,
    });
    fireEvent.click(dropdownTrigger);

    const inStockLegacyDisabledOption = await screen.findByRole("button", {
      name: /Color: Black • Size: M/i,
    });
    expect(inStockLegacyDisabledOption).not.toBeDisabled();

    const zeroStockDisabledOption = screen.getByRole("button", {
      name: /Color: Black • Size: XS/i,
    });
    expect(zeroStockDisabledOption).toBeDisabled();

    fireEvent.click(inStockLegacyDisabledOption);

    await waitFor(() => {
      expect(screen.getByText(/SKU: AXABH-M-Black/i)).toBeInTheDocument();
    });
  });

  it("reflects newly updated stock (0 -> 50) for the same product _id when modal is reopened", async () => {
    currentMockProductData = makeMockProduct(0, "disabled");
    const { rerender } = render(
      <EditOrderItemsModal order={baseOrder} isOpen={true} onClose={vi.fn()} />
    );

    fireEvent.click(
      await screen.findByRole("button", { name: /Color: Matte Black • Size: XL/i })
    );
    expect(
      await screen.findByRole("button", { name: /Color: Black • Size: M/i })
    ).toBeDisabled();

    // Simulate closing modal, updating stock to 50 in Product Editor, and reopening modal
    rerender(<EditOrderItemsModal order={baseOrder} isOpen={false} onClose={vi.fn()} />);
    currentMockProductData = makeMockProduct(50, "disabled");
    rerender(<EditOrderItemsModal order={baseOrder} isOpen={true} onClose={vi.fn()} />);

    fireEvent.click(
      await screen.findByRole("button", { name: /Color: Matte Black • Size: XL/i })
    );
    const refreshedOption = await screen.findByRole("button", {
      name: /Color: Black • Size: M/i,
    });
    expect(refreshedOption).not.toBeDisabled();
    expect(refreshedOption).toHaveTextContent("Stock: 50");
  });

  it("matches the current variant by fallbackSku when order item has no variantId", async () => {
    const legacyOrderNoVariantId: any = {
      ...baseOrder,
      items: [
        {
          productId: "prod_axor_1",
          name: "Axor X Altor Apex Smart Bluetooth Helmet",
          sku: "axabh-m-black",
          unitPrice: 7910,
          quantity: 1,
          slug: "axor-x-altor-apex",
        },
      ],
    };

    render(<EditOrderItemsModal order={legacyOrderNoVariantId} isOpen={true} onClose={vi.fn()} />);

    const matchedTrigger = await screen.findByRole("button", {
      name: /Color: Black • Size: M/i,
    });
    expect(matchedTrigger).toBeInTheDocument();
  });

  it("preserves original order item unitPrice if admin switches away and switches back to original variant", async () => {
    const discountedOrder: any = {
      ...baseOrder,
      pricing: { total: 6500, shipping: 0, couponDiscount: 0, codHandlingFee: 0 },
      items: [
        {
          productId: "prod_axor_1",
          variantId: "v-xl",
          name: "Axor X Altor Apex Smart Bluetooth Helmet",
          sku: "AXABH-XL-Matte Black",
          unitPrice: 6500,
          quantity: 1,
          slug: "axor-x-altor-apex",
        },
      ],
    };

    render(<EditOrderItemsModal order={discountedOrder} isOpen={true} onClose={vi.fn()} />);

    // Switch XL -> M (current catalog price 7910)
    fireEvent.click(
      await screen.findByRole("button", { name: /Color: Matte Black • Size: XL/i })
    );
    fireEvent.click(await screen.findByRole("button", { name: /Color: Black • Size: M/i }));
    expect(await screen.findByText(/₹7,910(\.00)? each/i)).toBeInTheDocument();

    // Switch back M -> XL (must restore original order unitPrice 6500)
    fireEvent.click(
      await screen.findByRole("button", { name: /Color: Black • Size: M/i })
    );
    fireEvent.click(
      await screen.findByRole("button", { name: /Color: Matte Black • Size: XL/i })
    );
    expect(await screen.findByText(/₹6,500(\.00)? each/i)).toBeInTheDocument();
  });
});
