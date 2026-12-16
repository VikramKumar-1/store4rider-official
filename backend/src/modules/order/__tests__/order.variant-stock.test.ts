import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../order.repository");
vi.mock("../../product/product.repository");
vi.mock("../../payment/payment.repository");
vi.mock("../../settings/setting.repository");
vi.mock("../../user/user.repository", () => ({
  UserRepository: { findById: vi.fn().mockResolvedValue(null) },
}));
vi.mock("../../cart/cart.service", () => ({
  CartService: { clearCart: vi.fn().mockResolvedValue(true) },
}));
vi.mock("../../coupon/coupon.service", () => ({
  CouponService: { incrementUsage: vi.fn().mockResolvedValue(true) },
}));
vi.mock("../../../core/payments/PaymentGatewayFactory", () => ({
  PaymentGatewayFactory: {
    create: vi.fn(() => ({
      createOrder: vi.fn().mockResolvedValue({
        gatewayOrderId: "TXN_TEST_1",
        gatewayResponse: { order_id: "TXN_TEST_1" },
      }),
    })),
  },
}));
vi.mock("../../../core/database/transaction", () => ({
  withTransactionSafe: vi.fn().mockImplementation(async (cb: any) => cb(undefined)),
}));
vi.mock("../../../core/queue/email.queue", () => ({
  addEmailJob: vi.fn(),
}));
vi.mock("../../../core/notifications/whatsapp", () => ({
  sendOrderConfirmedWhatsApp: vi.fn().mockResolvedValue(undefined),
  sendPaymentFailedWhatsApp: vi.fn().mockResolvedValue(undefined),
  sendExchangeUpdateWhatsApp: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../../core/events/adminEventHub", () => ({
  adminEventHub: { publish: vi.fn() },
}));
vi.mock("../../shipping/shipment.service", () => ({
  ShipmentService: {
    checkServiceability: vi.fn().mockResolvedValue({
      serviceable: true,
      available: true,
      codAvailable: true,
    }),
  },
}));

import { OrderService } from "../order.service";
import { OrderRepository } from "../order.repository";
import { ProductRepository } from "../../product/product.repository";
import { PaymentRepository } from "../../payment/payment.repository";
import { SettingRepository } from "../../settings/setting.repository";

const baseShippingAddress = {
  fullName: "Vikram Kumar",
  phone: "+919876543210",
  addressLine1: "12 MG Road",
  city: "Bengaluru",
  state: "Karnataka",
  pincode: "560001",
  country: "India",
};

describe("OrderService.createOrder — Variant & Child Stock Consistency", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(SettingRepository.getSettings).mockResolvedValue({
      taxRate: 18,
      gstPricingMode: "inclusive",
      freeShippingThreshold: 0,
      shippingCost: 0,
    } as any);
    vi.mocked(OrderRepository.create).mockImplementation(async (data: any) => ({
      _id: "ord_created_1",
      ...data,
    }));
    vi.mocked(OrderRepository.updateStatus).mockResolvedValue(undefined as any);
    vi.mocked(PaymentRepository.create).mockResolvedValue({ _id: "pay_1" } as any);
  });

  it("matches embedded variant case-insensitively with whitespace and persists canonical variantId and variant price", async () => {
    vi.mocked(ProductRepository.findById).mockResolvedValue({
      _id: "prod_1",
      name: "Axor Helmet",
      sku: "AXOR-BASE",
      slug: "axor-helmet",
      basePrice: 5500,
      stockStatus: 1,
      variants: [
        { id: "var_xl", sku: "AXOR-BLK-XL ", price: 5500, specialPrice: 4800, stock: 48 },
      ],
    } as any);

    await OrderService.createOrder(undefined, {
      paymentMethod: "ccavenue",
      shippingAddress: baseShippingAddress,
      guestEmail: "rider@example.com",
      items: [{ productId: "prod_1", variantId: " axor-blk-xl ", quantity: 1 }],
    } as any);

    const createdPayload = vi.mocked(OrderRepository.create).mock.calls[0]?.[0] as any;
    expect(createdPayload.items[0].variantId).toBe("AXOR-BLK-XL");
    expect(createdPayload.items[0].sku).toBe("AXOR-BLK-XL");
    expect(createdPayload.items[0].unitPrice).toBe(4800);
  });

  it("rejects invalid variantId on products with embedded variants BEFORE payment instead of falling back to parent qty", async () => {
    vi.mocked(ProductRepository.findById).mockResolvedValue({
      _id: "prod_2",
      name: "Rynox Gloves",
      sku: "RYN-GLV",
      slug: "rynox-gloves",
      basePrice: 3137.6,
      qty: 48,
      stockStatus: 1,
      variants: [
        { id: "var_m", sku: "RYN-GLV-M", price: 3137.6, stock: 48 },
      ],
    } as any);

    await expect(
      OrderService.createOrder(undefined, {
        paymentMethod: "ccavenue",
        shippingAddress: baseShippingAddress,
        guestEmail: "rider@example.com",
        items: [{ productId: "prod_2", variantId: "WRONG-SKU", quantity: 1 }],
      } as any)
    ).rejects.toThrow(/invalid or unavailable/i);

    expect(OrderRepository.create).not.toHaveBeenCalled();
  });

  it("clears legacy variantId === product._id on simple products without embedded variants", async () => {
    vi.mocked(ProductRepository.findById).mockResolvedValue({
      _id: "67a1b2c3d4e5f60718293a4b",
      name: "Chain Lube",
      sku: "LUBE-01",
      slug: "chain-lube",
      basePrice: 450,
      qty: 48,
      stockStatus: 1,
      variants: [],
    } as any);
    vi.mocked(ProductRepository.findLinkedChildProduct).mockResolvedValue(null);

    await OrderService.createOrder(undefined, {
      paymentMethod: "ccavenue",
      shippingAddress: baseShippingAddress,
      guestEmail: "rider@example.com",
      items: [{ productId: "67a1b2c3d4e5f60718293a4b", variantId: "67a1b2c3d4e5f60718293a4b", quantity: 1 }],
    } as any);

    const createdPayload = vi.mocked(OrderRepository.create).mock.calls[0]?.[0] as any;
    expect(createdPayload.items[0].variantId).toBeUndefined();
    expect(createdPayload.items[0].sku).toBe("LUBE-01");
  });

  it("validates stock and price against linked child product doc when parent configurable has empty variants", async () => {
    vi.mocked(ProductRepository.findById).mockResolvedValue({
      _id: "parent_1",
      name: "Riding Jacket",
      sku: "JKT-PAR",
      slug: "riding-jacket",
      productType: "configurable",
      configurableVariations: "sku=JKT-PAR-M,size=M",
      basePrice: 6000,
      qty: 48,
      stockStatus: 1,
      variants: [],
    } as any);
    vi.mocked(ProductRepository.findLinkedChildProduct).mockResolvedValue({
      _id: "child_m",
      sku: "JKT-PAR-M",
      basePrice: 6500,
      specialPrice: 5900,
      qty: 0,
      stockStatus: 0,
      allowBackorders: false,
    } as any);

    await expect(
      OrderService.createOrder(undefined, {
        paymentMethod: "ccavenue",
        shippingAddress: baseShippingAddress,
        guestEmail: "rider@example.com",
        items: [{ productId: "parent_1", variantId: "JKT-PAR-M", quantity: 1 }],
      } as any)
    ).rejects.toThrow(/currently out of stock/i);
  });

  it("blocks configurable products with embedded variants BEFORE payment when variantId is missing", async () => {
    vi.mocked(ProductRepository.findById).mockResolvedValue({
      _id: "prod_conf_missing",
      name: "Axor Apex Helmet",
      sku: "AXOR-APX",
      slug: "axor-apex-helmet",
      productType: "configurable",
      basePrice: 4999,
      qty: 10,
      stockStatus: 1,
      variants: [
        { id: "v_m", sku: "AXOR-APX-M", price: 4999, stock: 5 },
      ],
    } as any);

    await expect(
      OrderService.createOrder(undefined, {
        paymentMethod: "ccavenue",
        shippingAddress: baseShippingAddress,
        guestEmail: "rider@example.com",
        items: [{ productId: "prod_conf_missing", quantity: 1 }],
      } as any)
    ).rejects.toThrow(/Please select a size\/variant/i);

    expect(OrderRepository.create).not.toHaveBeenCalled();
  });

  it("sums duplicate cart rows for the same simple or variant item when checking max available stock", async () => {
    vi.mocked(ProductRepository.findById).mockResolvedValue({
      _id: "67a1b2c3d4e5f60718293a4b",
      name: "NGK Iridium Spark Plug",
      sku: "CR9EIX",
      slug: "ngk-cr9eix",
      productType: "simple",
      basePrice: 816,
      qty: 1,
      stockStatus: 1,
      variants: [],
    } as any);
    vi.mocked(ProductRepository.findLinkedChildProduct).mockResolvedValue(null);

    await expect(
      OrderService.createOrder(undefined, {
        paymentMethod: "ccavenue",
        shippingAddress: baseShippingAddress,
        guestEmail: "rider@example.com",
        items: [
          { productId: "67a1b2c3d4e5f60718293a4b", variantId: "67a1b2c3d4e5f60718293a4b", quantity: 1 },
          { productId: "67a1b2c3d4e5f60718293a4b", quantity: 1 },
        ],
      } as any)
    ).rejects.toThrow(/Only 1 unit available in stock/i);

    expect(OrderRepository.create).not.toHaveBeenCalled();
  });
});
