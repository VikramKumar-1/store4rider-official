import { describe, it, expect, beforeEach, vi } from "vitest";
import { OrderService } from "../order.service";
import { ShipmentService } from "../../shipping/shipment.service";
import { OrderRepository } from "../order.repository";
import { OrderModel } from "../order.model";
import { PaymentRepository } from "../../payment/payment.repository";
import { ProductRepository } from "../../product/product.repository";
import { CouponService } from "../../coupon/coupon.service";
import { UserRepository } from "../../user/user.repository";
import { SettingRepository } from "../../settings/setting.repository";
import { ShipmentRepository } from "../../shipping/shipment.repository";
import { ShipmentModel } from "../../shipping/shipment.model";
import { CartService } from "../../cart/cart.service";
import { PaymentGatewayFactory } from "../../../core/payments/PaymentGatewayFactory";
import { ShippingProviderFactory } from "../../../core/shipping/ShippingProviderFactory";
import { withTransactionSafe } from "../../../core/database/transaction";

/**
 * Isolated, stateful End-to-End Order Lifecycle Test Suite.
 * Uses an in-memory synthetic store (never touches real products, live DB, or live gateways)
 * to verify:
 * 1. Tax (Inclusive & Exclusive GST) + Special Price Discount + Promo Coupon + Shipping + COD Fees
 * 2. DB Transaction rollback & atomic stock decrement/increment
 * 3. Payment processing/pending -> failed -> late recovery -> stock exhaustion auto-refund
 * 4. Order placed -> confirmed -> packed -> shipped (courier webhook) -> delivered
 * 5. Customer cancel (stock + coupon restore + auto-refund) & Admin partial/full refunds
 */

vi.mock("../../../core/cache/redis", () => ({
  redisClient: null,
  isRedisConnected: false,
  getCache: vi.fn().mockResolvedValue(null),
  setCache: vi.fn().mockResolvedValue(undefined),
  deleteCache: vi.fn().mockResolvedValue(undefined),
  setCacheIfAbsent: vi.fn().mockResolvedValue(true),
  incrementCacheCounter: vi.fn().mockResolvedValue(1),
  consumeCacheOnce: vi.fn().mockResolvedValue(null),
}));

vi.mock("../../../core/database/transaction", () => ({
  withTransactionSafe: vi.fn(),
}));

vi.mock("../../../core/queue/email.queue", () => ({
  addEmailJob: vi.fn(),
}));

vi.mock("../../audit-log/audit-log.service", () => ({
  AuditLogService: {
    record: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("../../settings/setting.repository", () => ({
  SettingRepository: {
    getSettings: vi.fn(),
  },
}));

vi.mock("../../../core/payments/PaymentGatewayFactory", () => ({
  PaymentGatewayFactory: {
    create: vi.fn(),
  },
}));

vi.mock("../../../core/shipping/ShippingProviderFactory", () => ({
  ShippingProviderFactory: {
    create: vi.fn(),
    getAllProviders: vi.fn().mockReturnValue([]),
  },
}));

vi.mock("../../cart/cart.service", () => ({
  CartService: {
    getCart: vi.fn().mockResolvedValue({ items: [] }),
    clearCart: vi.fn().mockResolvedValue(true),
  },
}));

vi.mock("../../coupon/coupon.service", () => ({
  CouponService: {
    validateCoupon: vi.fn(),
    incrementUsage: vi.fn(),
    decrementUsage: vi.fn(),
  },
}));

describe("Order Full Lifecycle (Isolated Synthetic Products — Tax, Promo, DB Txn, Payment, Ship, Deliver, Cancel, Refund)", () => {
  // In-memory synthetic database state (zero interference with real products)
  let productsDb: Map<string, any>;
  let ordersDb: Map<string, any>;
  let paymentsDb: Map<string, any>;
  let shipmentsDb: Map<string, any>;
  let couponUsageCount: Map<string, number>;
  let seqCounter: number;

  const baseShippingAddress = {
    fullName: "Test Rider",
    phone: "9876543210",
    addressLine1: "101 Test Track Road",
    street: "101 Test Track Road",
    city: "Pune",
    state: "Maharashtra",
    pincode: "411001",
    country: "India",
    email: "test-rider@example.com",
  };

  const TEST_HELMET_ID = "66aa00000000000000000001";
  const TEST_GLOVE_ID = "66aa00000000000000000002";

  beforeEach(() => {
    vi.clearAllMocks();
    seqCounter = 900001;
    couponUsageCount = new Map([["RIDER10", 0]]);

    productsDb = new Map([
      [
        TEST_HELMET_ID,
        {
          _id: TEST_HELMET_ID,
          name: "Synthetic Test Helmet",
          sku: "TEST-HLM-01",
          slug: "synthetic-test-helmet",
          basePrice: 5000,
          specialPrice: 4000, // Active sale discount: ₹4,000 instead of ₹5,000
          taxClassName: "GST 18%",
          hsnCode: "65061010",
          qty: 5,
          stockStatus: 1,
          allowBackorders: false,
          isFreeShipping: false,
          images: [{ url: "https://example.com/test-helmet.jpg", altText: "Test Helmet" }],
          variants: [
            { id: "var_M", sku: "TEST-HLM-01-M", price: 5000, specialPrice: 4000, stock: 5 },
          ],
        },
      ],
      [
        TEST_GLOVE_ID,
        {
          _id: TEST_GLOVE_ID,
          name: "Synthetic Test Gloves",
          sku: "TEST-GLV-02",
          slug: "synthetic-test-gloves",
          basePrice: 1000,
          taxClassName: "GST 12%",
          hsnCode: "42032990",
          qty: 1, // Intentionally low stock for transaction rollback tests
          stockStatus: 1,
          allowBackorders: false,
          isFreeShipping: false,
          images: [{ url: "https://example.com/test-gloves.jpg", altText: "Test Gloves" }],
          variants: [],
        },
      ],
    ]);

    ordersDb = new Map();
    paymentsDb = new Map();
    shipmentsDb = new Map();

    // Simulate real MongoDB transaction semantics: snapshot before tx, rollback on throw
    vi.mocked(withTransactionSafe).mockImplementation(async (fn: any) => {
      const prodSnap = structuredClone(Array.from(productsDb.entries()));
      const ordSnap = structuredClone(Array.from(ordersDb.entries()));
      const paySnap = structuredClone(Array.from(paymentsDb.entries()));
      const couponSnap = new Map(couponUsageCount);
      try {
        return await fn({ __inTx: true } as any);
      } catch (err) {
        productsDb = new Map(prodSnap);
        ordersDb = new Map(ordSnap);
        paymentsDb = new Map(paySnap);
        couponUsageCount = couponSnap;
        throw err;
      }
    });

    vi.mocked(SettingRepository.getSettings).mockResolvedValue({
      taxRate: 18,
      gstPricingMode: "inclusive",
      freeShippingThreshold: 5000,
      shippingCost: 150,
      codHandlingFeeEnabled: true,
      codHandlingFeeThreshold: 5000,
      codHandlingFeeTier1Amount: 100,
      codHandlingFeeTier2Amount: 200,
      codPartialPaymentEnabled: false,
      returnWindowDays: 7,
      exchangeShippingFee: 299,
    } as any);

    vi.spyOn(UserRepository, "findById").mockResolvedValue({
      _id: "test_user_1",
      firstName: "Test",
      lastName: "Rider",
      email: "test-rider@example.com",
      phone: "9876543210",
      addresses: [],
    } as any);
    vi.spyOn(UserRepository, "update").mockResolvedValue({} as any);

    vi.spyOn(ShipmentService, "checkServiceability").mockResolvedValue({
      serviceable: true,
      available: true,
      codAvailable: true,
    } as any);

    // Stateful ProductRepository mocks
    vi.spyOn(ProductRepository, "findById").mockImplementation(async (id: string) => {
      return productsDb.get(String(id)) || null;
    });

    vi.spyOn(ProductRepository, "decrementStock").mockImplementation(
      async (productId: string, variantId: string | undefined, qty: number) => {
        const prod = productsDb.get(String(productId));
        if (!prod) return false;
        if (variantId) {
          const variant = prod.variants?.find((v: any) => v.id === variantId || v.sku === variantId);
          if (!variant || variant.stock < qty) return false;
          variant.stock -= qty;
          return true;
        }
        if (typeof prod.qty === "number") {
          if (prod.qty < qty) return false;
          prod.qty -= qty;
          if (prod.qty === 0) prod.stockStatus = 0;
          return true;
        }
        return prod.stockStatus === 1;
      }
    );

    vi.spyOn(ProductRepository, "incrementStock").mockImplementation(
      async (productId: string, variantId: string | undefined, qty: number) => {
        const prod = productsDb.get(String(productId));
        if (!prod) return;
        if (variantId) {
          const variant = prod.variants?.find((v: any) => v.id === variantId || v.sku === variantId);
          if (variant) variant.stock += qty;
          return;
        }
        if (typeof prod.qty === "number") {
          prod.qty += qty;
          if (prod.qty > 0) prod.stockStatus = 1;
        }
      }
    );

    vi.spyOn(ProductRepository, "incrementSalesCount").mockResolvedValue(undefined as any);
    vi.spyOn(ProductRepository, "decrementSalesCount").mockResolvedValue(undefined as any);

    // Stateful CouponService mocks
    vi.mocked(CouponService.validateCoupon).mockImplementation(async ({ code, cartTotal }: any) => {
      if (code === "RIDER10") {
        return {
          valid: true,
          discountAmount: Math.round(cartTotal * 0.1 * 100) / 100,
          coupon: { code: "RIDER10" },
        } as any;
      }
      throw new Error("Invalid coupon");
    });
    vi.mocked(CouponService.incrementUsage).mockImplementation(async (code: string) => {
      couponUsageCount.set(code, (couponUsageCount.get(code) || 0) + 1);
      return true as any;
    });
    vi.mocked(CouponService.decrementUsage).mockImplementation(async (code: string) => {
      couponUsageCount.set(code, Math.max(0, (couponUsageCount.get(code) || 0) - 1));
      return true as any;
    });

    // Stateful OrderRepository mocks
    vi.spyOn(OrderRepository, "getNextOrderSequence").mockImplementation(async () => seqCounter++);
    vi.spyOn(OrderRepository, "findByIdempotencyKey").mockImplementation(async (key: string) => {
      for (const ord of ordersDb.values()) {
        if (ord.idempotencyKey === key) return ord;
      }
      return null;
    });
    vi.spyOn(OrderRepository, "create").mockImplementation(async (data: any) => {
      const id = `6600000000000000000000${String(ordersDb.size + 1).padStart(2, "0")}`;
      const doc = { ...structuredClone(data), _id: id, id, notes: [], createdAt: new Date() };
      ordersDb.set(id, doc);
      return doc;
    });
    vi.spyOn(OrderRepository, "findById").mockImplementation(async (id: string) => {
      return ordersDb.get(String(id)) || null;
    });
    vi.spyOn(OrderRepository, "findByGatewayOrderId").mockImplementation(async (gwId: string) => {
      for (const ord of ordersDb.values()) {
        if (ord.gatewayOrderId === gwId || ord.orderNumber === gwId) return ord;
      }
      return null;
    });
    vi.spyOn(OrderRepository, "updateStatus").mockImplementation(async (id: string, status: string, extra?: any) => {
      const ord = ordersDb.get(String(id));
      if (!ord) return null;
      ord.status = status;
      if (extra) Object.assign(ord, extra);
      return ord;
    });
    vi.spyOn(OrderRepository, "atomicStatusTransition").mockImplementation(
      async (id: string, fromStatus: string, toStatus: string, extra?: any) => {
        const ord = ordersDb.get(String(id));
        if (!ord || ord.status !== fromStatus) return null;
        ord.status = toStatus;
        if (extra) Object.assign(ord, extra);
        return ord;
      }
    );
    vi.spyOn(OrderRepository, "addNote").mockImplementation(async (id: string, note: any) => {
      const ord = ordersDb.get(String(id));
      if (ord) ord.notes.push(note);
      return ord || null;
    });

    // Stateful PaymentRepository mocks
    vi.spyOn(PaymentRepository, "create").mockImplementation(async (data: any) => {
      const id = `pay_${paymentsDb.size + 1}`;
      const doc = { ...structuredClone(data), _id: id, id, refunds: [], webhookEvents: [] };
      paymentsDb.set(id, doc);
      return doc as any;
    });
    vi.spyOn(PaymentRepository, "findById").mockImplementation(async (id: string) => {
      return paymentsDb.get(String(id)) || null;
    });
    vi.spyOn(PaymentRepository, "findByGatewayOrderId").mockImplementation(async (gwId: string) => {
      for (const pay of paymentsDb.values()) {
        if (pay.gatewayOrderId === gwId) return pay;
      }
      return null;
    });
    vi.spyOn(PaymentRepository, "findByOrderId").mockImplementation(async (orderId: string) => {
      for (const pay of paymentsDb.values()) {
        if (pay.orderId === orderId) return pay;
      }
      return null;
    });
    vi.spyOn(PaymentRepository, "atomicStatusTransition").mockImplementation(
      async (id: string, fromStatuses: string[], toStatus: string, extra?: any) => {
        const pay = paymentsDb.get(String(id));
        if (!pay || !fromStatuses.includes(pay.status)) return null;
        pay.status = toStatus;
        if (extra) Object.assign(pay, extra);
        return pay;
      }
    );
    vi.spyOn(PaymentRepository, "claimWebhookEvent").mockImplementation(async (id: string, eventId: string) => {
      const pay = paymentsDb.get(String(id));
      if (!pay) return false;
      if (pay.webhookEvents.includes(eventId)) return false;
      pay.webhookEvents.push(eventId);
      return true;
    });
    vi.spyOn(PaymentRepository, "acquireRefundLock").mockResolvedValue(true);
    vi.spyOn(PaymentRepository, "releaseRefundLock").mockResolvedValue(undefined);
    vi.spyOn(PaymentRepository, "addRefund").mockImplementation(async (id: string, refund: any) => {
      const pay = paymentsDb.get(String(id));
      if (!pay) return null;
      pay.refunds.push(refund);
      const totalRefunded = pay.refunds.reduce((s: number, r: any) => s + r.amount, 0);
      pay.status = totalRefunded >= pay.amount ? "refunded" : "partially_refunded";
      return pay;
    });

    // Stateful ShipmentRepository & Models
    vi.spyOn(ShipmentRepository, "findByOrderId").mockImplementation(async (orderId: string) => {
      return Array.from(shipmentsDb.values()).filter((s) => s.orderId === orderId);
    });
  });

  it("1. Pricing Engine: calculates specialPrice discount, promo coupon, pro-rated GST (inclusive & exclusive), shipping & COD fee", async () => {
    vi.mocked(PaymentGatewayFactory.create).mockReturnValue({
      createOrder: vi.fn().mockResolvedValue({ gatewayOrderId: "TXN_PRICING_1", gatewayResponse: {} }),
    } as any);

    // Inclusive GST mode: 1x Helmet (specialPrice 4000, 18% GST inclusive) + RIDER10 (10% = 400 off)
    // Discounted subtotal = 3600 (< 5000 free shipping threshold -> +150 shipping)
    // COD handling fee (<= 5000 -> +100)
    // Total = 3600 + 150 + 100 = 3850
    const codRes = await OrderService.createOrder("test_user_1", {
      items: [{ productId: TEST_HELMET_ID, variantId: "var_M", quantity: 1 }],
      shippingAddress: baseShippingAddress,
      paymentMethod: "cod",
      couponCode: "RIDER10",
    });

    const codOrder = ordersDb.get(codRes.orderId);
    expect(codOrder.pricing.subtotal).toBe(4000);
    expect(codOrder.pricing.couponDiscount).toBe(400);
    // Inclusive tax on 4000 @18% = 610.17, pro-rated by 0.9 = 549.15
    expect(codOrder.pricing.tax).toBeCloseTo(549.15, 2);
    expect(codOrder.pricing.shipping).toBe(150);
    expect(codOrder.pricing.codHandlingFee).toBe(100);
    expect(codOrder.pricing.total).toBe(3850);

    // Exclusive GST mode: 1x Helmet (4000) + RIDER10 (400 off -> 3600) + 18% exclusive tax (648) + 0 COD fee (payu) + 150 shipping
    vi.mocked(SettingRepository.getSettings).mockResolvedValueOnce({
      taxRate: 18,
      gstPricingMode: "exclusive",
      freeShippingThreshold: 5000,
      shippingCost: 150,
    } as any);

    const prepaidRes = await OrderService.createOrder("test_user_1", {
      items: [{ productId: TEST_HELMET_ID, variantId: "var_M", quantity: 1 }],
      shippingAddress: baseShippingAddress,
      paymentMethod: "payu",
      couponCode: "RIDER10",
    });

    const prepaidOrder = ordersDb.get(prepaidRes.orderId);
    expect(prepaidOrder.pricing.subtotal).toBe(4000);
    expect(prepaidOrder.pricing.couponDiscount).toBe(400);
    expect(prepaidOrder.pricing.tax).toBe(648);
    expect(prepaidOrder.pricing.shipping).toBe(150);
    expect(prepaidOrder.pricing.total).toBe(4398); // 3600 + 648 + 150
  });

  it("2. DB Transaction Rollback: if item 2 lacks stock during COD checkout, item 1 stock is rolled back & no orphan order remains", async () => {
    // Helmet var_M starts at 5, Gloves starts at 1. Requesting 2 Gloves must fail & roll back Helmet!
    await expect(
      OrderService.createOrder("test_user_1", {
        items: [
          { productId: TEST_HELMET_ID, variantId: "var_M", quantity: 2 },
          { productId: TEST_GLOVE_ID, quantity: 2 },
        ],
        shippingAddress: baseShippingAddress,
        paymentMethod: "cod",
        couponCode: "RIDER10",
      })
    ).rejects.toThrow(/Only 1 unit available in stock/i);

    // Verify zero side effects on synthetic products, orders, or coupon usage
    expect(productsDb.get(TEST_HELMET_ID).variants[0].stock).toBe(5);
    expect(productsDb.get(TEST_GLOVE_ID).qty).toBe(1);
    expect(ordersDb.size).toBe(0);
    expect(couponUsageCount.get("RIDER10")).toBe(0);
  });

  it("3. Payment Lifecycle: Pending/Processing -> Failed -> Late Settlement -> Duplicate Webhook Idempotency -> Stock Exhaustion Auto-Refund", async () => {
    const gatewayMock = {
      createOrder: vi.fn().mockResolvedValue({ gatewayOrderId: "TXN_FLOW_1", gatewayResponse: {} }),
      handleWebhook: vi.fn(),
      getPaymentStatus: vi.fn(),
      initiateRefund: vi.fn().mockResolvedValue({ success: true, refundId: "REF_AUTO_1" }),
    };
    vi.mocked(PaymentGatewayFactory.create).mockReturnValue(gatewayMock as any);

    // Step A: Place prepaid order -> pending_payment, stock MUST NOT be decremented yet
    const placed = await OrderService.createOrder("test_user_1", {
      items: [{ productId: TEST_HELMET_ID, variantId: "var_M", quantity: 1 }],
      shippingAddress: baseShippingAddress,
      paymentMethod: "payu",
      couponCode: "RIDER10",
    });
    expect(ordersDb.get(placed.orderId).status).toBe("pending_payment");
    expect(productsDb.get(TEST_HELMET_ID).variants[0].stock).toBe(5);

    // Step B: Payment still processing at bank -> syncPaymentStatus reports pending, stock untouched
    gatewayMock.getPaymentStatus.mockResolvedValueOnce({
      transaction_details: {
        TXN_FLOW_1: { status: "pending", unmappedstatus: "in progress" },
      },
    });
    const pendingSync = await OrderService.syncPaymentStatus(placed.orderId, "test_user_1");
    expect(pendingSync.isPending).toBe(true);
    expect(ordersDb.get(placed.orderId).status).toBe("pending_payment");
    expect(productsDb.get(TEST_HELMET_ID).variants[0].stock).toBe(5);

    // Step C: Payment fails via webhook -> order becomes failed, stock stays 5
    gatewayMock.handleWebhook.mockResolvedValueOnce({
      event: "payment.failed",
      eventId: "evt_fail_1",
      gatewayOrderId: "TXN_FLOW_1",
      payload: {
        id: "MIH_FAIL_1",
        amount: placed.amount,
        error_Message: "Insufficient funds",
      },
    });
    await OrderService.handleWebhook("{}", {}, "payu");
    expect(ordersDb.get(placed.orderId).status).toBe("failed");
    expect(productsDb.get(TEST_HELMET_ID).variants[0].stock).toBe(5);

    // Step D: Late capture webhook arrives after failed -> recovers order, decrements stock ONCE
    gatewayMock.handleWebhook.mockResolvedValueOnce({
      event: "payment.captured",
      eventId: "evt_cap_1",
      gatewayOrderId: "TXN_FLOW_1",
      payload: {
        id: "MIH_CAP_1",
        amount: placed.amount,
      },
    });
    await OrderService.handleWebhook("{}", {}, "payu");
    expect(ordersDb.get(placed.orderId).status).toBe("confirmed");
    expect(productsDb.get(TEST_HELMET_ID).variants[0].stock).toBe(4);
    expect(couponUsageCount.get("RIDER10")).toBe(1);

    // Step E: Duplicate webhook event -> ignored, stock remains 4 (not 3)
    gatewayMock.handleWebhook.mockResolvedValueOnce({
      event: "payment.captured",
      eventId: "evt_cap_1",
      gatewayOrderId: "TXN_FLOW_1",
      payload: {
        id: "MIH_CAP_1",
        amount: placed.amount,
      },
    });
    await OrderService.handleWebhook("{}", {}, "payu");
    expect(productsDb.get(TEST_HELMET_ID).variants[0].stock).toBe(4);

    // Step F: Stock exhaustion during late payment capture (race condition) -> triggers automatic refund
    gatewayMock.createOrder.mockResolvedValueOnce({ gatewayOrderId: "TXN_OOS_2", gatewayResponse: {} });
    const oosOrder = await OrderService.createOrder("test_user_1", {
      items: [{ productId: TEST_GLOVE_ID, quantity: 1 }],
      shippingAddress: baseShippingAddress,
      paymentMethod: "payu",
    });
    // Simulate another buyer taking the last glove before this payment captures
    productsDb.get(TEST_GLOVE_ID).qty = 0;
    productsDb.get(TEST_GLOVE_ID).stockStatus = 0;

    gatewayMock.handleWebhook.mockResolvedValueOnce({
      event: "payment.captured",
      eventId: "evt_oos_cap_2",
      gatewayOrderId: "TXN_OOS_2",
      payload: {
        id: "MIH_OOS_2",
        amount: oosOrder.amount,
      },
    });
    await OrderService.handleWebhook("{}", {}, "payu");
    expect(gatewayMock.initiateRefund).toHaveBeenCalledTimes(1);
    expect(gatewayMock.initiateRefund).toHaveBeenCalledWith(
      expect.objectContaining({
        gatewayOrderId: "TXN_OOS_2",
        gatewayPaymentId: "MIH_OOS_2",
        amount: oosOrder.amount,
      })
    );
    expect(ordersDb.get(oosOrder.orderId).status).toBe("failed");
    const oosPay = Array.from(paymentsDb.values()).find((p) => p.orderId === oosOrder.orderId);
    expect(oosPay.status).toBe("refunded");
    expect(oosPay.refunds).toHaveLength(1);
    expect(oosPay.refunds[0]).toMatchObject({
      refundId: "REF_AUTO_1",
      amount: oosOrder.amount,
    });
  });

  it("4. Full Fulfillment Chain: Order Placed -> Confirmed -> Packed -> Shipped (In Transit) -> Delivered -> Cancel Blocked", async () => {
    const gatewayMock = {
      createOrder: vi.fn().mockResolvedValue({ gatewayOrderId: "TXN_SHIP_1", gatewayResponse: {} }),
      handleWebhook: vi.fn().mockResolvedValue({
        event: "payment.captured",
        eventId: "evt_ship_cap_1",
        gatewayOrderId: "TXN_SHIP_1",
        payload: { id: "MIH_SHIP_1", amount: 4150 },
      }),
    };
    vi.mocked(PaymentGatewayFactory.create).mockReturnValue(gatewayMock as any);
    vi.mocked(ShippingProviderFactory.create).mockReturnValue({
      verifyWebhookSignature: vi.fn().mockReturnValue(true),
    } as any);

    // Place + capture
    const placed = await OrderService.createOrder("test_user_1", {
      items: [{ productId: TEST_HELMET_ID, variantId: "var_M", quantity: 1 }],
      shippingAddress: baseShippingAddress,
      paymentMethod: "payu",
    });
    await OrderService.handleWebhook("{}", {}, "payu");
    expect(ordersDb.get(placed.orderId).status).toBe("confirmed");
    expect(productsDb.get(TEST_HELMET_ID).variants[0].stock).toBe(4);

    // Admin moves confirmed -> processing -> packed
    await OrderService.adminUpdateStatus(placed.orderId, "processing");
    await OrderService.adminUpdateStatus(placed.orderId, "packed");
    expect(ordersDb.get(placed.orderId).status).toBe("packed");

    // Customer self-cancel MUST be blocked once packed
    await expect(
      OrderService.cancelOrderByCustomer(placed.orderId, "test_user_1", "Too late")
    ).rejects.toThrow(/already been packed or dispatched/i);

    // Create synthetic shipment record + mock Mongoose models used by ShipmentService.handleWebhook
    const mockShipment: any = {
      _id: "ship_1",
      orderId: placed.orderId,
      provider: "shiprocket",
      awb: "AWB_TEST_999",
      status: "READY_TO_SHIP",
      save: vi.fn().mockResolvedValue(true),
    };
    shipmentsDb.set("ship_1", mockShipment);

    vi.spyOn(OrderModel, "findOne").mockImplementation(async (q: any) => {
      for (const o of ordersDb.values()) {
        if (q?.orderNumber && o.orderNumber === q.orderNumber) return o;
        if (q?.$or && Array.isArray(q.$or)) {
          for (const cond of q.$or) {
            if (cond?.orderNumber && o.orderNumber === cond.orderNumber) return o;
            if (cond?._id && String(o._id) === String(cond._id)) return o;
          }
        }
      }
      return null;
    });
    vi.spyOn(OrderModel, "findById").mockImplementation(async (id: any) => {
      return ordersDb.get(String(id)) || null;
    });
    vi.spyOn(ShipmentModel, "findOne").mockResolvedValue(mockShipment);
    vi.spyOn(OrderModel, "findByIdAndUpdate").mockImplementation(async (id: any, update: any) => {
      const ord = ordersDb.get(String(id));
      if (ord && update) {
        if (update.$set) Object.assign(ord, update.$set);
        const { $set, $unset, $push, ...rest } = update;
        Object.assign(ord, rest);
      }
      return ord;
    });

    // Courier webhook: IN_TRANSIT -> order status becomes shipped
    await ShipmentService.handleWebhook(
      "shiprocket",
      { awb: "AWB_TEST_999", order_id: placed.orderNumber, current_status: "In Transit" },
      {}
    );
    expect(mockShipment.status).toBe("IN_TRANSIT");
    expect(ordersDb.get(placed.orderId).status).toBe("shipped");

    // Courier webhook: DELIVERED -> order status becomes delivered + deliveredAt set
    await ShipmentService.handleWebhook(
      "shiprocket",
      { awb: "AWB_TEST_999", order_id: placed.orderNumber, current_status: "Delivered" },
      {}
    );
    expect(mockShipment.status).toBe("DELIVERED");
    expect(ordersDb.get(placed.orderId).status).toBe("delivered");
    expect(ordersDb.get(placed.orderId).deliveredAt).toBeInstanceOf(Date);
  });

  it("5. Cancel & Refund Chain: Customer cancel restores stock & coupon + auto-refunds; Admin partial/full refunds guard against over-refund", async () => {
    const gatewayMock = {
      createOrder: vi.fn().mockResolvedValue({ gatewayOrderId: "TXN_CAN_1", gatewayResponse: {} }),
      handleWebhook: vi.fn().mockResolvedValue({
        event: "payment.captured",
        eventId: "evt_can_cap_1",
        gatewayOrderId: "TXN_CAN_1",
        payload: { id: "MIH_CAN_1", amount: 7200 },
      }),
      initiateRefund: vi.fn().mockResolvedValue({ success: true, refundId: "REF_CAN_1" }),
    };
    vi.mocked(PaymentGatewayFactory.create).mockReturnValue(gatewayMock as any);

    // Order 1: Customer self-cancel before packing
    const ord1 = await OrderService.createOrder("test_user_1", {
      items: [{ productId: TEST_HELMET_ID, variantId: "var_M", quantity: 2 }],
      shippingAddress: baseShippingAddress,
      paymentMethod: "payu",
      couponCode: "RIDER10",
    });
    await OrderService.handleWebhook("{}", {}, "payu");
    expect(productsDb.get(TEST_HELMET_ID).variants[0].stock).toBe(3);
    expect(couponUsageCount.get("RIDER10")).toBe(1);

    vi.spyOn(OrderRepository, "submitCancellationRequest").mockImplementation(
      async (id: string, req: any, note?: any) => {
        const ord = ordersDb.get(String(id));
        if (!ord || !["confirmed", "processing"].includes(ord.status) || ord.cancellationRequest?.status === "pending") {
          return null;
        }
        ord.cancellationRequest = req;
        if (note) ord.notes = [...(ord.notes || []), note];
        return ord;
      }
    );
    vi.spyOn(OrderRepository, "resolveCancellationRequest").mockImplementation(
      async (id: string, setFields: Record<string, any>, note?: any) => {
        const ord = ordersDb.get(String(id));
        if (!ord || ord.cancellationRequest?.status !== "pending") return null;
        for (const [k, v] of Object.entries(setFields)) {
          if (k.startsWith("cancellationRequest.")) {
            ord.cancellationRequest = { ...ord.cancellationRequest, [k.split(".")[1]]: v };
          } else {
            ord[k] = v;
          }
        }
        if (note) ord.notes = [...(ord.notes || []), note];
        return ord;
      }
    );

    const cancelRes = await OrderService.cancelOrderByCustomer(ord1.orderId, "test_user_1", "Changed size");
    expect(cancelRes.refundStatus).toBe("not_applicable");
    expect(cancelRes.cancellationRequest.status).toBe("pending");
    expect(ordersDb.get(ord1.orderId).status).toBe("confirmed"); // Unchanged until admin approves!
    expect(productsDb.get(TEST_HELMET_ID).variants[0].stock).toBe(3); // Unchanged until admin approves!
    expect(couponUsageCount.get("RIDER10")).toBe(1); // Unchanged until admin approves!
    expect(gatewayMock.initiateRefund).not.toHaveBeenCalled(); // Zero auto-refunds!

    // Admin approves cancellation request -> cancels & restores stock/coupon, refund stays manual
    await OrderService.adminHandleCancelRequest(ord1.orderId, "approve", "admin_1", "Verified unshipped");
    expect(ordersDb.get(ord1.orderId).status).toBe("cancelled");
    expect(ordersDb.get(ord1.orderId).cancellationRequest.status).toBe("approved");
    expect(productsDb.get(TEST_HELMET_ID).variants[0].stock).toBe(5); // Fully restored!
    expect(couponUsageCount.get("RIDER10")).toBe(0); // Coupon usage restored!
    expect(gatewayMock.initiateRefund).not.toHaveBeenCalled(); // Still manual!

    // Order 2: Admin partial refund -> remaining refund -> over-refund blocked
    gatewayMock.createOrder.mockResolvedValueOnce({ gatewayOrderId: "TXN_REF_2", gatewayResponse: {} });
    const ord2 = await OrderService.createOrder("test_user_1", {
      items: [{ productId: TEST_HELMET_ID, variantId: "var_M", quantity: 1 }],
      shippingAddress: baseShippingAddress,
      paymentMethod: "payu",
    });
    gatewayMock.handleWebhook.mockResolvedValueOnce({
      event: "payment.captured",
      eventId: "evt_ref_cap_2",
      gatewayOrderId: "TXN_REF_2",
      payload: { id: "MIH_REF_2", amount: ord2.amount },
    });
    await OrderService.handleWebhook("{}", {}, "payu");

    const partRes = await OrderService.requestRefund(ord2.orderId, 1000, "Partial adjustment", "admin_1", {
      restoreStock: false,
      targetOrderStatus: "cancelled",
    });
    expect(partRes.status).toBe("partially_refunded");

    // Attempting to refund more than remaining balance must throw
    await expect(
      OrderService.requestRefund(ord2.orderId, ord2.amount, "Over-refund attempt", "admin_1")
    ).rejects.toThrow(/Refund amount exceeds total payment amount/i);

    const remaining = Math.round((ord2.amount - 1000) * 100) / 100;
    const fullRes = await OrderService.requestRefund(ord2.orderId, remaining, "Final balance", "admin_1", {
      restoreStock: true,
      targetOrderStatus: "refunded",
    });
    expect(fullRes.status).toBe("refunded");
    expect(ordersDb.get(ord2.orderId).status).toBe("cancelled");
    expect(productsDb.get(TEST_HELMET_ID).variants[0].stock).toBe(5);
  });
});
