import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AdminOrderDetailModule } from "../AdminOrderDetailModule";

let mockOrder: any = null;
let mockShipments: any[] = [];

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }),
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/stores/useAuthStore", () => ({
  useAuthStore: () => ({ user: { role: "super_admin", name: "Admin" } }),
}));

vi.mock("@/core/hooks/useOrderById", () => ({
  useAdminOrderById: () => ({ data: mockOrder, isLoading: false }),
}));

vi.mock("@/core/hooks/useShipments", () => ({
  useOrderShipments: () => ({ data: mockShipments }),
}));

vi.mock("@/core/hooks/useWarehouses", () => ({
  useWarehouses: () => ({ data: [{ _id: "wh1", name: "Pune Hub", state: "Maharashtra", isDefault: true }] }),
}));

vi.mock("@/core/hooks/usePaymentSettings", () => ({
  usePublicSettings: () => ({ data: {} }),
}));

vi.mock("@/core/hooks/useOrderActions", () => ({
  useGenerateInvoice: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/core/hooks/useAdminShipments", () => ({
  usePushToShiprocket: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
  useCancelShipment: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
  useSyncTracking: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
  useLinkShiprocketShipment: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock("@/core/hooks/useAdminOrders", () => {
  const noopMutation = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false });
  return {
    useAdminUpdateOrderStatus: noopMutation,
    useAdminAddOrderNote: noopMutation,
    useAdminRefundOrder: noopMutation,
    useAdminHandleCancelRequest: noopMutation,
    useAdminHandleReturn: noopMutation,
    useAdminCompleteExchange: noopMutation,
    useAdminDeleteOrder: noopMutation,
    useAdminResendInvoiceEmail: noopMutation,
    useAdminAssignWarehouse: noopMutation,
    useAdminSendWhatsAppConfirm: noopMutation,
    useAdminReplyWhatsApp: noopMutation,
    useAdminSendInvoiceWhatsApp: noopMutation,
    useAdminExchangePickup: noopMutation,
    useAdminExchangeQc: noopMutation,
    useAdminSettleExchangeFee: noopMutation,
    useAdminDispatchReplacement: noopMutation,
    useAdminEditOrderItems: noopMutation,
  };
});

function renderModule(orderId = "ord_test_1") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AdminOrderDetailModule orderId={orderId} />
    </QueryClientProvider>
  );
}

describe("AdminOrderDetailModule - Notifications Delivery Tracker", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockShipments = [];
  });

  it("renders accurate WA & Email counts, IST timestamps, destination hub shipment timestamps, invoice PDF rows, and System (Auto) chat sender", () => {
    mockOrder = {
      _id: "ord_test_1",
      orderNumber: "OD-S4R-9001",
      status: "shipped",
      paymentMethod: "payu",
      createdAt: "2026-12-28T08:00:00.000Z",
      confirmedWaSentAt: "2026-12-28T08:01:00.000Z",
      confirmedEmailSentAt: "2026-12-28T08:01:05.000Z",
      shippedWaSentAt: "2026-12-28T09:00:00.000Z",
      shippedEmailSentAt: "2026-12-28T09:00:10.000Z",
      whatsappVerificationStatus: "confirmed",
      whatsappMessages: [
        {
          direction: "outbound",
          text: "Order confirmed template sent for #OD-S4R-9001",
          sender: "system",
          timestamp: "2026-12-28T08:01:00.000Z",
        },
        {
          direction: "inbound",
          text: "Yes, confirm",
          sender: "9876543210",
          timestamp: "2026-12-28T08:02:00.000Z",
        },
        {
          direction: "outbound",
          text: "Invoice PDF sent on WhatsApp (#OD-S4R-9001)",
          sender: "admin",
          timestamp: "2026-12-28T08:15:00.000Z",
        },
      ],
      notes: [
        {
          text: "Tax Invoice resent via email to rider@example.com",
          author: "admin",
          timestamp: "2026-12-28T08:16:00.000Z",
        },
      ],
      items: [{ name: "Rynox Helmet", sku: "RYX-H1", quantity: 1, unitPrice: 5000, taxRate: 18, taxAmount: 763 }],
      pricing: { subtotal: 5000, shipping: 0, discount: 0, tax: 763, taxRate: 18, total: 5000 },
      shippingAddress: {
        fullName: "Vikram Kumar",
        phone: "9876543210",
        addressLine1: "MG Road",
        city: "Pune",
        state: "Maharashtra",
        pincode: "411001",
        country: "India",
      },
    };
    mockShipments = [
      {
        _id: "sh_1",
        orderId: "ord_test_1",
        provider: "shiprocket",
        shipmentType: "forward",
        shipmentId: "sr_1",
        status: "IN_TRANSIT",
        awb: "AWB12345",
        courierName: "Delhivery",
        events: [],
        length: 10,
        breadth: 10,
        height: 10,
        weight: 1,
        destinationHubWaSentAt: "2026-12-28T10:00:00.000Z",
        destinationHubEmailSentAt: "2026-12-28T10:00:05.000Z",
      },
    ];

    renderModule("ord_test_1");

    const tracker = screen.getByTestId("notifications-tracker");
    expect(within(tracker).getByText("WA: 4/9")).toBeDefined();
    expect(within(tracker).getByText("Email: 4/9")).toBeDefined();
    expect(within(tracker).getByText("Order Confirmed")).toBeDefined();
    expect(within(tracker).getByText("Confirmed")).toBeDefined();
    expect(within(tracker).getByText("Invoice PDF")).toBeDefined();
    expect(within(tracker).getByText("Reached Destination Hub")).toBeDefined();

    // WhatsApp chat distinguishes System (Auto) vs Admin vs Customer
    expect(screen.getByText(/System \(Auto\)/)).toBeDefined();
    expect(screen.getByText(/Customer •/)).toBeDefined();
    expect(screen.getByText(/Admin •/)).toBeDefined();
  });

  it("shows red Failed badge with error reason tooltip when order_confirmed WA failed and was not sent", () => {
    mockOrder = {
      _id: "ord_fail_1",
      orderNumber: "OD-S4R-FAIL",
      status: "confirmed",
      paymentMethod: "cod",
      createdAt: "2026-12-28T08:00:00.000Z",
      notes: [
        {
          text: "[WhatsApp Failed] Order confirmed template failed: Invalid phone number",
          author: "system",
          timestamp: "2026-12-28T08:01:00.000Z",
        },
      ],
      items: [{ name: "Gloves", sku: "GLV-1", quantity: 1, unitPrice: 1200, taxRate: 18, taxAmount: 183 }],
      pricing: { subtotal: 1200, shipping: 0, discount: 0, tax: 183, taxRate: 18, total: 1200 },
      shippingAddress: {
        fullName: "Test Rider",
        phone: "12345",
        addressLine1: "Test St",
        city: "Mumbai",
        state: "Maharashtra",
        pincode: "400001",
        country: "India",
      },
    };

    renderModule("ord_fail_1");

    const tracker = screen.getByTestId("notifications-tracker");
    expect(within(tracker).getByText("WA: 0/9")).toBeDefined();
    expect(within(tracker).getByText("Email: 0/9")).toBeDefined();
    const failedBadge = within(tracker).getByText("Failed");
    expect(failedBadge.getAttribute("title")).toContain("Invalid phone number");
  });

  it("shows Sent (Legacy/Manual) fallback when old order has whatsappVerificationStatus without confirmedWaSentAt", () => {
    mockOrder = {
      _id: "ord_legacy_1",
      orderNumber: "OD-S4R-LEG",
      status: "confirmed",
      paymentMethod: "payu",
      whatsappVerificationStatus: "sent",
      createdAt: "2026-12-20T08:00:00.000Z",
      items: [{ name: "Jacket", sku: "JKT-1", quantity: 1, unitPrice: 4000, taxRate: 18, taxAmount: 610 }],
      pricing: { subtotal: 4000, shipping: 0, discount: 0, tax: 610, taxRate: 18, total: 4000 },
      shippingAddress: {
        fullName: "Legacy Rider",
        phone: "9876543210",
        addressLine1: "Old St",
        city: "Delhi",
        state: "Delhi",
        pincode: "110001",
        country: "India",
      },
    };

    renderModule("ord_legacy_1");

    const tracker = screen.getByTestId("notifications-tracker");
    expect(within(tracker).getByText("Sent (Legacy/Manual)")).toBeDefined();
    expect(within(tracker).getByText("Awaiting Reply")).toBeDefined();
    expect(within(tracker).getByText("Not Tracked (Old Order)")).toBeDefined();
    expect(within(tracker).getByText("WA: 1/9")).toBeDefined();
  });

  it("shows Not Tracked (Old Order) on both WA and Email when pre-tracking order has no proof", () => {
    mockOrder = {
      _id: "ord_old_untracked_1",
      orderNumber: "OD-S4R-OLD",
      status: "delivered",
      paymentMethod: "payu",
      createdAt: "2026-12-10T08:00:00.000Z",
      items: [{ name: "Helmet", sku: "HLM-1", quantity: 1, unitPrice: 3000, taxRate: 18, taxAmount: 458 }],
      pricing: { subtotal: 3000, shipping: 0, discount: 0, tax: 458, taxRate: 18, total: 3000 },
      shippingAddress: {
        fullName: "Old Rider",
        phone: "9876543210",
        addressLine1: "Old Rd",
        city: "Pune",
        state: "Maharashtra",
        pincode: "411001",
        country: "India",
      },
    };

    renderModule("ord_old_untracked_1");

    const tracker = screen.getByTestId("notifications-tracker");
    expect(within(tracker).getAllByText("Not Tracked (Old Order)")).toHaveLength(2);
  });

  it("renders inline Skipped and Failed reasons from notificationIssues across WhatsApp and Email rows", () => {
    mockOrder = {
      _id: "ord_issues_1",
      orderNumber: "OD-S4R-ISSUES",
      status: "shipped",
      paymentMethod: "payu",
      createdAt: "2026-12-28T11:30:00.000Z",
      notificationIssues: {
        confirmed_wa: {
          status: "skipped",
          reason: "WHATSAPP_TEMPLATE_ORDER_CONFIRMED is not configured",
          at: "2026-12-28T11:30:05.000Z",
        },
        shipped_email: {
          status: "failed",
          reason: "Email address is not verified in SES",
          at: "2026-12-28T12:00:00.000Z",
        },
      },
      items: [{ name: "Boots", sku: "BT-1", quantity: 1, unitPrice: 6000, taxRate: 18, taxAmount: 915 }],
      pricing: { subtotal: 6000, shipping: 0, discount: 0, tax: 915, taxRate: 18, total: 6000 },
      shippingAddress: {
        fullName: "Test Rider",
        phone: "9876543210",
        addressLine1: "Test Rd",
        city: "Pune",
        state: "Maharashtra",
        pincode: "411001",
        country: "India",
      },
    };

    renderModule("ord_issues_1");

    const tracker = screen.getByTestId("notifications-tracker");
    expect(within(tracker).getByText("Skipped")).toBeDefined();
    expect(within(tracker).getByText("WHATSAPP_TEMPLATE_ORDER_CONFIRMED is not configured")).toBeDefined();
    expect(within(tracker).getByText("Failed")).toBeDefined();
    expect(within(tracker).getByText("Email address is not verified in SES")).toBeDefined();
  });

  it("renders pending customer cancellation request banner with Approve & Reject actions and manual refund warning", () => {
    mockOrder = {
      _id: "ord_cancel_req_1",
      orderNumber: "OD-CR-1",
      status: "confirmed",
      paymentMethod: "snapmint",
      createdAt: "2026-12-28T11:30:00.000Z",
      cancellationRequest: {
        status: "pending",
        reason: "Ordered wrong helmet size",
        requestedAt: "2026-12-28T12:00:00.000Z",
      },
      paymentSummary: {
        id: "pay_cr_1",
        gateway: "snapmint",
        status: "captured",
        amount: 9251,
        totalRefunded: 0,
        refundableAmount: 9251,
        refunds: [],
      },
      items: [{ name: "Helmet", sku: "H-1", quantity: 1, unitPrice: 9251, taxRate: 18, taxAmount: 1411 }],
      pricing: { subtotal: 9251, shipping: 0, discount: 0, tax: 1411, taxRate: 18, total: 9251 },
      shippingAddress: {
        fullName: "Test Rider",
        phone: "9876543210",
        addressLine1: "Test Rd",
        city: "Pune",
        state: "Maharashtra",
        pincode: "411001",
        country: "India",
      },
    };

    renderModule("ord_cancel_req_1");

    expect(screen.getByText(/Customer Cancellation Request — Pending Approval/i)).toBeDefined();
    expect(screen.getByText("Ordered wrong helmet size")).toBeDefined();
    expect(screen.getByText(/MANUAL via Issue Refund/i)).toBeDefined();
    expect(screen.getByRole("button", { name: /Reject Request/i })).toBeDefined();
    expect(screen.getByRole("button", { name: /Approve & Cancel Order/i })).toBeDefined();
  });
});
