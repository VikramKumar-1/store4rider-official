import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { CartService } from "../cart.service";
import { CartRepository } from "../cart.repository";
import { UserRepository } from "../../user/user.repository";
import { OrderModel } from "../../order/order.model";
import * as whatsapp from "../../../core/notifications/whatsapp";

describe("CartService.processAbandonedCartReminders", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.restoreAllMocks();
    process.env.WHATSAPP_PROVIDER = "aisensy";
    process.env.WHATSAPP_TEMPLATE_ABANDONED_CART = "abandoned_cart_reminder";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("skips cleanly when WHATSAPP_TEMPLATE_ABANDONED_CART is not configured", async () => {
    delete process.env.WHATSAPP_TEMPLATE_ABANDONED_CART;
    const find1Spy = vi.spyOn(CartRepository, "findAbandonedCartsForReminder1");

    const metrics = await CartService.processAbandonedCartReminders();
    expect(metrics).toEqual({ checked: 0, reminder1Sent: 0, reminder2Sent: 0 });
    expect(find1Spy).not.toHaveBeenCalled();
  });

  it("sends stage 1 and stage 2 reminders once, skips users with subsequent confirmed orders, and releases claim on transient failure", async () => {
    const cart1Updated = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const cart2Updated = new Date(Date.now() - 50 * 60 * 60 * 1000);
    const cartOrderedUpdated = new Date(Date.now() - 3 * 60 * 60 * 1000);

    vi.spyOn(CartRepository, "findAbandonedCartsForReminder1").mockResolvedValue([
      {
        _id: "cart_1",
        userId: "user_1",
        updatedAt: cart1Updated,
        items: [{ productId: "p1", quantity: 1, product: { name: "Helmet", selectedSize: "L" } }],
      },
      {
        _id: "cart_ordered",
        userId: "user_ordered",
        updatedAt: cartOrderedUpdated,
        items: [{ productId: "p2", quantity: 1, product: { name: "Gloves" } }],
      },
    ]);
    vi.spyOn(CartRepository, "findAbandonedCartsForReminder2").mockResolvedValue([
      {
        _id: "cart_2",
        userId: "user_2",
        updatedAt: cart2Updated,
        abandonedReminder1SentAt: new Date(Date.now() - 48 * 60 * 60 * 1000),
        items: [{ productId: "p3", quantity: 1, product: { name: "Jacket", selectedColor: "Red" } }],
      },
    ]);

    vi.spyOn(UserRepository, "findById").mockImplementation(async (uid: string) => {
      if (uid === "user_1") return { _id: uid, firstName: "Vikram", phone: "9876543210" } as any;
      if (uid === "user_ordered") return { _id: uid, firstName: "Amit", phone: "9876543211" } as any;
      if (uid === "user_2") return { _id: uid, firstName: "Rahul", phone: "9876543212" } as any;
      return null;
    });

    vi.spyOn(OrderModel, "exists").mockImplementation((query: any) => {
      if (query?.userId === "user_ordered") return Promise.resolve({ _id: "ord_done" } as any);
      return Promise.resolve(null);
    });

    const claimSpy = vi.spyOn(CartRepository, "claimAbandonedReminder").mockResolvedValue({ _id: "claimed" });
    const releaseSpy = vi.spyOn(CartRepository, "releaseAbandonedReminder").mockResolvedValue(undefined);
    const sendSpy = vi
      .spyOn(whatsapp, "sendAbandonedCartWhatsApp")
      .mockResolvedValueOnce({ sent: true, provider: "aisensy" })
      .mockResolvedValueOnce({ sent: false, provider: "aisensy", reason: "Network error" });

    const metrics = await CartService.processAbandonedCartReminders();

    expect(metrics).toEqual({ checked: 3, reminder1Sent: 1, reminder2Sent: 0 });
    expect(claimSpy).toHaveBeenCalledTimes(2);
    expect(claimSpy).toHaveBeenCalledWith("cart_1", cart1Updated, "abandonedReminder1SentAt");
    expect(claimSpy).toHaveBeenCalledWith("cart_2", cart2Updated, "abandonedReminder2SentAt");
    expect(sendSpy).toHaveBeenCalledTimes(2);
    // Transient network error on cart_2 must release claim for retry
    expect(releaseSpy).toHaveBeenCalledWith("cart_2", "abandonedReminder2SentAt");
  });
});
