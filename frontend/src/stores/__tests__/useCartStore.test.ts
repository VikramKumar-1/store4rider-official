import { describe, it, expect, beforeEach, vi } from "vitest";
import { useCartStore } from "../useCartStore";

describe("useCartStore — Persistence, Refresh & Delete Integrity", () => {
  beforeEach(() => {
    localStorage.clear();
    useCartStore.setState({
      items: [],
      isLoaded: false,
      currentUserId: null,
      isDrawerOpen: false,
    });
    vi.clearAllMocks();
  });

  it("persists guest cart items in localStorage and restores them on simulated page refresh", () => {
    useCartStore.getState().switchUserCart(null);

    useCartStore.getState().addItem({
      id: "item-1",
      productId: "prod-1",
      variantId: "SKU-BLK-M",
      quantity: 2,
      product: {
        id: "prod-1",
        name: "Axor Apex Helmet",
        price: 4999,
        basePrice: 5499,
        selectedColor: "Black",
        selectedSize: "M",
      },
    });

    // Simulate full page refresh (reset in-memory Zustand state, then re-hydrate via switchUserCart)
    useCartStore.setState({ items: [], isLoaded: false, currentUserId: null });
    useCartStore.getState().switchUserCart(null);

    const state = useCartStore.getState();
    expect(state.isLoaded).toBe(true);
    expect(state.items).toHaveLength(1);
    expect(state.items[0].product?.name).toBe("Axor Apex Helmet");
    expect(state.items[0].product?.selectedColor).toBe("Black");
    expect(state.items[0].product?.selectedSize).toBe("M");
    expect(state.items[0].quantity).toBe(2);
  });

  it("keeps deleted item removed across refresh and clears guest storage backup", () => {
    useCartStore.getState().switchUserCart(null);

    useCartStore.getState().addItem({
      id: "item-1",
      productId: "prod-1",
      variantId: "SKU-1",
      quantity: 1,
      product: { id: "prod-1", name: "Gloves", price: 1200 },
    });

    useCartStore.getState().removeItem("prod-1", "SKU-1", "item-1");

    // Simulate refresh
    useCartStore.setState({ items: [], isLoaded: false, currentUserId: null });
    useCartStore.getState().switchUserCart(null);

    expect(useCartStore.getState().items).toHaveLength(0);
    expect(JSON.parse(localStorage.getItem("s4r_cart_guest") || "[]")).toHaveLength(0);
  });

  it("never resurrects a deleted item when a slower add/fetch server request resolves after removeItem", async () => {
    const mockGet = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(
            () =>
              resolve({
                data: {
                  data: {
                    items: [{ id: "srv-1", productId: "prod-1", variantId: "SKU-1", quantity: 1 }],
                  },
                },
              }),
            20
          )
        )
    );
    const mockDelete = vi.fn().mockResolvedValue({
      data: { data: { items: [] } },
    });

    vi.doMock("@/core/api/client", () => ({
      apiClient: {
        get: mockGet,
        delete: mockDelete,
        post: vi.fn(),
        put: vi.fn(),
      },
    }));

    // Hydrate logged-in user (triggers slow GET /cart)
    localStorage.setItem(
      "s4r_cart_user_user-1",
      JSON.stringify([{ id: "srv-1", productId: "prod-1", variantId: "SKU-1", quantity: 1 }])
    );
    useCartStore.getState().switchUserCart("user-1");

    // User immediately deletes the item while GET /cart is still in flight
    useCartStore.getState().removeItem("prod-1", "SKU-1", "srv-1");
    expect(useCartStore.getState().items).toHaveLength(0);

    // Wait for queued server calls to settle
    await new Promise((resolve) => setTimeout(resolve, 60));

    expect(useCartStore.getState().items).toHaveLength(0);
    expect(JSON.parse(localStorage.getItem("s4r_cart_user_user-1") || "[]")).toHaveLength(0);
  });

  it("merges an existing legacy simple-product row (variantId === productId) with a new undefined-variantId add", () => {
    useCartStore.getState().switchUserCart(null);

    useCartStore.getState().addItem({
      id: "legacy-1",
      productId: "6af181778ce2a255f3ce729f",
      variantId: "6af181778ce2a255f3ce729f",
      quantity: 1,
      product: { id: "6af181778ce2a255f3ce729f", name: "NGK Spark Plug", price: 816 },
    });

    useCartStore.getState().addItem({
      id: "new-2",
      productId: "6af181778ce2a255f3ce729f",
      variantId: undefined,
      quantity: 3,
      product: { id: "6af181778ce2a255f3ce729f", name: "NGK Spark Plug", price: 816 },
    });

    const items = useCartStore.getState().items;
    expect(items).toHaveLength(1);
    expect(items[0].quantity).toBe(4);
    expect(items[0].variantId).toBeUndefined();
  });
});
