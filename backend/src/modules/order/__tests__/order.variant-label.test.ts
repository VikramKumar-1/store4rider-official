import { describe, it, expect, vi, beforeEach } from "vitest";
import { OrderService } from "../order.service";
import { ProductModel } from "../../product/product.model";
import { formatVariantDisplayLabel, resolveOrderItemVariantDisplay } from "@store4riders/shared-utils";

describe("OrderService.enrichOrderVariantLabels (AUTH-007 / BUG-008)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("resolves raw 24-char hex variantId and SKU items to readable labels without mutating variantId", async () => {
    const prodId = "674000000000000000000111";
    const varHexId = "674000000000000000000222";
    const findChain = {
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([
        {
          _id: prodId,
          variants: [
            {
              id: varHexId,
              sku: "HELMET-BLK-L",
              attributes: { color: "Matte Black", size: "L" },
            },
            {
              id: "var-2",
              sku: "HELMET-RED-M",
              attributes: { size: "M" },
            },
          ],
        },
      ]),
    };
    const findSpy = vi.spyOn(ProductModel, "find").mockReturnValue(findChain as any);

    const orders = [
      {
        _id: "ord-1",
        items: [
          {
            productId: prodId,
            variantId: varHexId,
            sku: "HELMET-BLK-L",
            name: "Test Riding Helmet",
          },
          {
            productId: prodId,
            variantId: "HELMET-RED-M",
            sku: "HELMET-RED-M",
            name: "Test Riding Helmet Red",
          },
          {
            productId: prodId,
            variantId: "674000000000000000000999",
            sku: "UNKNOWN-SKU",
            name: "Deleted Variant Product",
          },
        ],
      },
    ];

    const enriched = await OrderService.enrichOrderVariantLabels(orders);
    expect(findSpy).toHaveBeenCalledTimes(1);

    const [first, second, third] = enriched[0].items;
    // variantId MUST stay untouched operationally
    expect(first.variantId).toBe(varHexId);
    expect(first.variantLabel).toBe("Matte Black / L");

    expect(second.variantId).toBe("HELMET-RED-M");
    expect(second.variantLabel).toBe("Size: M");

    // Unknown variant does not crash and UI helper hides raw 24-char hex ID
    expect(third.variantLabel).toBeUndefined();
    expect(resolveOrderItemVariantDisplay(third)).toBeUndefined();
  });

  it("handles deleted products or DB errors gracefully without throwing", async () => {
    vi.spyOn(ProductModel, "find").mockImplementation(() => {
      throw new Error("DB unreachable");
    });

    const orders = [
      {
        _id: "ord-2",
        items: [
          {
            productId: "674000000000000000000333",
            variantId: "674000000000000000000444",
            sku: "SKU-1",
            name: "Orphaned Helmet",
          },
        ],
      },
    ];

    const result = await OrderService.enrichOrderVariantLabels(orders);
    expect(result).toHaveLength(1);
    expect(formatVariantDisplayLabel({ color: "Blue", size: "XL" })).toBe("Blue / XL");
    expect(resolveOrderItemVariantDisplay({ variantId: "Size: L" })).toBe("Size: L");
    expect(resolveOrderItemVariantDisplay({ variantId: "674000000000000000000444" })).toBeUndefined();
  });
});
