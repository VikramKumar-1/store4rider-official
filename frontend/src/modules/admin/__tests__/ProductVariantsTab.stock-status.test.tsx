import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("next/image", () => ({
  default: ({ src, alt, fill: _fill, ...props }: any) => <img src={src} alt={alt} {...props} />,
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

vi.mock("@/core/hooks/useCategories", () => ({
  useCategoryTree: () => ({ data: [] }),
}));

vi.mock("../components/product-form/modals/ColorSwatchModal", () => ({
  ColorSwatchModal: () => null,
}));

vi.mock("../components/product-form/modals/AddSizeRunModal", () => ({
  AddSizeRunModal: () => null,
}));

vi.mock("../components/SizeChartUploader", () => ({
  SizeChartUploader: () => null,
}));

const useProductFormContextMock = vi.fn();
vi.mock("../components/product-form/ProductFormContext", () => ({
  useProductFormContext: () => useProductFormContextMock(),
}));

import { ProductVariantsTab } from "../components/product-form/tabs/ProductVariantsTab";

describe("ProductVariantsTab — Stock & Status Sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("auto-enables a disabled variant when stock is updated to > 0 and displays Disabled badge when disabled", () => {
    let variantsState: any[] = [
      {
        id: "v-m",
        sku: "AXABH-M-Black",
        color: "Black",
        size: "M",
        price: 7910,
        stock: 0,
        status: "disabled",
        imageUrl: "https://cdn.example.com/axor.webp",
      },
    ];
    const setVariants = vi.fn((updater: any) => {
      variantsState = typeof updater === "function" ? updater(variantsState) : updater;
    });

    useProductFormContextMock.mockReturnValue({
      variants: variantsState,
      setVariants,
      colorSwatches: {},
      setColorSwatches: vi.fn(),
      sku: "AXABH",
      basePrice: 7910,
      specialPrice: "",
      name: "Axor X Altor Apex Smart Bluetooth Helmet",
      categoryId: "motorcycle-helmets",
      attributeSetCode: "",
      images: [],
      setImages: vi.fn(),
      setVariantImageModalIndex: vi.fn(),
      sizeChart: "",
      setSizeChart: vi.fn(),
      productType: "configurable",
      handleDeleteVariant: vi.fn(),
    });

    render(<ProductVariantsTab />);

    expect(screen.getByText("Disabled")).toBeInTheDocument();

    const stockInput = screen.getByDisplayValue("0");
    fireEvent.change(stockInput, { target: { value: "50" } });

    expect(setVariants).toHaveBeenCalledTimes(1);
    expect(variantsState[0].stock).toBe(50);
    expect(variantsState[0].status).toBe("enabled");
  });

  it("allows one-click re-enabling via the Disabled badge even when stock is already > 0", () => {
    let variantsState: any[] = [
      {
        id: "v-m",
        sku: "AXABH-M-Black",
        color: "Black",
        size: "M",
        price: 7910,
        stock: 50,
        status: "disabled",
        imageUrl: "https://cdn.example.com/axor.webp",
      },
    ];
    const setVariants = vi.fn((updater: any) => {
      variantsState = typeof updater === "function" ? updater(variantsState) : updater;
    });

    useProductFormContextMock.mockReturnValue({
      variants: variantsState,
      setVariants,
      colorSwatches: {},
      setColorSwatches: vi.fn(),
      sku: "AXABH",
      basePrice: 7910,
      specialPrice: "",
      name: "Axor X Altor Apex Smart Bluetooth Helmet",
      categoryId: "motorcycle-helmets",
      attributeSetCode: "",
      images: [],
      setImages: vi.fn(),
      setVariantImageModalIndex: vi.fn(),
      sizeChart: "",
      setSizeChart: vi.fn(),
      productType: "configurable",
      handleDeleteVariant: vi.fn(),
    });

    render(<ProductVariantsTab />);

    const disabledBtn = screen.getByRole("button", { name: "Disabled" });
    fireEvent.click(disabledBtn);

    expect(variantsState[0].status).toBe("enabled");
    expect(variantsState[0].stock).toBe(50);
  });
});
