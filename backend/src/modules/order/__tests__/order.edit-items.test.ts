import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { OrderService } from "../order.service";
import { OrderController } from "../order.controller";
import { OrderRepository } from "../order.repository";
import { ProductRepository } from "../../product/product.repository";
import { SettingRepository } from "../../settings/setting.repository";
import { ShipmentRepository } from "../../shipping/shipment.repository";
import { UserService } from "../../user/user.service";
import { OrderValidator } from "../order.validator";

vi.mock("../order.repository");
vi.mock("../../product/product.repository");
vi.mock("../../settings/setting.repository");
vi.mock("../../shipping/shipment.repository");
vi.mock("../../payment/payment.repository", () => ({
  PaymentRepository: {
    findByGatewayOrderId: vi.fn().mockResolvedValue(null),
    findByOrderId: vi.fn().mockResolvedValue(null),
  },
}));
vi.mock("../../user/user.service");
vi.mock("../../audit-log/audit-log.service", () => ({
  AuditLogService: { record: vi.fn().mockResolvedValue(undefined) },
}));
vi.mock("../../../core/database/transaction", () => ({
  withTransactionSafe: vi.fn().mockImplementation(async (cb: any) => cb(undefined)),
}));
vi.mock("../../../core/cache/redis", () => ({
  getCache: vi.fn().mockResolvedValue(null),
  setCache: vi.fn().mockResolvedValue(undefined),
  deleteCache: vi.fn().mockResolvedValue(undefined),
}));

const makeProduct = (overrides: any = {}) => ({
  _id: "prod_1",
  name: "Riding Jacket",
  sku: "RJ-BASE",
  slug: "riding-jacket",
  basePrice: 5000,
  taxClassName: "GST 18%",
  hsnCode: "6211",
  images: [{ url: "https://cdn.example.com/jacket.jpg" }],
  variants: [
    { id: "var_m", sku: "RJ-M", price: 5000, stock: 5, attributes: { size: "M" } },
    { id: "var_l", sku: "RJ-L", price: 5000, stock: 3, attributes: { size: "L" } },
  ],
  ...overrides,
});

const makeOrder = (overrides: any = {}) => ({
  _id: "order_1",
  id: "order_1",
  orderNumber: "S4R-100100",
  status: "packed",
  paymentMethod: "cod",
  items: [
    {
      productId: "prod_1",
      variantId: "var_m",
      name: "Riding Jacket",
      sku: "RJ-M",
      quantity: 2,
      unitPrice: 5000,
      taxRate: 18,
      taxAmount: 1525.42,
      hsnCode: "6211",
    },
  ],
  pricing: {
    subtotal: 10000,
    discount: 0,
    couponDiscount: 0,
    tax: 1525.42,
    taxRate: 18,
    shipping: 0,
    codHandlingFee: 100,
    total: 10100,
    codPartialPaymentAmount: 500,
    codAmountToCollect: 9600,
  },
  ...overrides,
});

describe("OrderService.adminEditOrderItems", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (SettingRepository.getSettings as any).mockResolvedValue({
      taxRate: 18,
      gstPricingMode: "inclusive",
    });
    (ShipmentRepository.findByOrderId as any).mockResolvedValue([]);
  });

  it("swaps variant/size, adjusts stock deltas, recalculates COD balance, and clears invoiceUrl", async () => {
    const existingOrder = makeOrder();
    (OrderRepository.findById as any).mockResolvedValue(existingOrder);
    (ProductRepository.findById as any).mockResolvedValue(makeProduct());
    (ProductRepository.decrementStock as any).mockResolvedValue(true);
    (ProductRepository.incrementStock as any).mockResolvedValue(undefined);
    (ProductRepository.incrementSalesCount as any).mockResolvedValue(true);
    (ProductRepository.decrementSalesCount as any).mockResolvedValue(true);
    (OrderRepository.updateItemsAndPricing as any).mockImplementation(async (_id: string, payload: any) => ({
      ...existingOrder,
      items: payload.items,
      pricing: payload.pricing,
      notes: [payload.note],
    }));

    const updated = await OrderService.adminEditOrderItems("order_1", "logistic_user_1", {
      items: [{ productId: "prod_1", variantId: "var_l", quantity: 1 }],
      reason: "Customer asked for size L instead of M",
    });

    // Decrement 1 of var_l, restore 2 of var_m
    expect(ProductRepository.decrementStock).toHaveBeenCalledWith("prod_1", "var_l", 1, undefined);
    expect(ProductRepository.incrementStock).toHaveBeenCalledWith("prod_1", "var_m", 2, undefined);
    // Net salesCount delta: 1 - 2 = -1
    expect(ProductRepository.decrementSalesCount).toHaveBeenCalledWith("prod_1", 1, undefined);

    expect(OrderRepository.updateItemsAndPricing).toHaveBeenCalledWith(
      "order_1",
      expect.objectContaining({
        clearInvoiceUrl: true,
        pricing: expect.objectContaining({
          subtotal: 5000,
          total: 5100,
          codAmountToCollect: 4600,
        }),
      }),
      undefined
    );
    expect(updated.items).toHaveLength(1);
    expect(updated.items[0].variantId).toBe("var_l");
    expect(updated.items[0].sku).toBe("RJ-L");
  });

  it("blocks editing when order status is shipped or delivered", async () => {
    (OrderRepository.findById as any).mockResolvedValue(makeOrder({ status: "shipped" }));

    await expect(
      OrderService.adminEditOrderItems("order_1", "admin_1", {
        items: [{ productId: "prod_1", variantId: "var_m", quantity: 1 }],
      })
    ).rejects.toThrow(/cannot be edited/i);
  });

  it("blocks editing when an active forward shipment with AWB exists", async () => {
    (OrderRepository.findById as any).mockResolvedValue(makeOrder({ status: "packed" }));
    (ShipmentRepository.findByOrderId as any).mockResolvedValue([
      { _id: "ship_1", shipmentType: "forward", status: "AWB_ASSIGNED", awb: "AWB123456" },
    ]);

    await expect(
      OrderService.adminEditOrderItems("order_1", "admin_1", {
        items: [{ productId: "prod_1", variantId: "var_l", quantity: 1 }],
      })
    ).rejects.toThrow(/active shipment/i);
  });

  it("rolls back already-decremented stock if a subsequent item has insufficient stock", async () => {
    (OrderRepository.findById as any).mockResolvedValue(makeOrder());
    (ProductRepository.findById as any)
      .mockResolvedValueOnce(makeProduct())
      .mockResolvedValueOnce(
        makeProduct({
          _id: "prod_2",
          name: "Gloves",
          sku: "GL-S",
          variants: [{ id: "var_s", sku: "GL-S", price: 1500, stock: 0 }],
        })
      );
    (ProductRepository.decrementStock as any)
      .mockResolvedValueOnce(true) // prod_1 var_l succeeds
      .mockResolvedValueOnce(false); // prod_2 var_s fails

    await expect(
      OrderService.adminEditOrderItems("order_1", "admin_1", {
        items: [
          { productId: "prod_1", variantId: "var_l", quantity: 1 },
          { productId: "prod_2", variantId: "var_s", quantity: 1 },
        ],
      })
    ).rejects.toThrow(/Insufficient stock/i);

    expect(ProductRepository.incrementStock).toHaveBeenCalledWith("prod_1", "var_l", 1, undefined);
    expect(OrderRepository.updateItemsAndPricing).not.toHaveBeenCalled();
  });
});

describe("OrderController.adminEditItems RBAC", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("forbids customer_care role from editing order items", async () => {
    vi.spyOn(OrderValidator, "extractUserId").mockReturnValue("care_1");
    (UserService.getRole as any).mockResolvedValue("customer_care");

    const req = new NextRequest("http://localhost:4000/api/v1/orders/admin/order_1/items", {
      method: "PUT",
      body: JSON.stringify({ items: [{ productId: "prod_1", quantity: 1 }] }),
    });

    await expect(OrderController.adminEditItems(req, "order_1")).rejects.toThrow(
      /Logistics or Admin access required/i
    );
  });

  it("allows logistic role to edit order items", async () => {
    vi.spyOn(OrderValidator, "extractUserId").mockReturnValue("logistic_1");
    (UserService.getRole as any).mockResolvedValue("logistic");
    vi.spyOn(OrderValidator, "validateAdminEditItems").mockResolvedValue({
      items: [{ productId: "prod_1", variantId: "var_l", quantity: 1 }],
      reason: "Size change",
    });
    (OrderRepository.findById as any).mockResolvedValue(makeOrder());
    vi.spyOn(OrderService, "adminEditOrderItems").mockResolvedValue(
      makeOrder({
        items: [{ productId: "prod_1", variantId: "var_l", sku: "RJ-L", quantity: 1, unitPrice: 5000 }],
        pricing: { total: 5100 },
      })
    );

    const req = new NextRequest("http://localhost:4000/api/v1/orders/admin/order_1/items", {
      method: "PUT",
      body: JSON.stringify({ items: [{ productId: "prod_1", variantId: "var_l", quantity: 1 }] }),
    });

    const res = await OrderController.adminEditItems(req, "order_1");
    expect(res.status).toBe(200);
    expect(OrderService.adminEditOrderItems).toHaveBeenCalledWith(
      "order_1",
      "logistic_1",
      {
        items: [{ productId: "prod_1", variantId: "var_l", quantity: 1 }],
        reason: "Size change",
      }
    );
  });
});
