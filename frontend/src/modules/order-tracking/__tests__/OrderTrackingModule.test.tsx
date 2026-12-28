import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { OrderTrackingModule } from "../components/OrderTrackingModule";

const mockUseOrderById = vi.fn();
const mockUseOrderShipments = vi.fn();

vi.mock("@/core/hooks/useOrderById", () => ({
  useOrderById: (...args: any[]) => mockUseOrderById(...args),
}));

vi.mock("@/core/hooks/useShipments", () => ({
  useOrderShipments: (...args: any[]) => mockUseOrderShipments(...args),
}));

vi.mock("@/core/hooks/usePaymentSettings", () => ({
  usePublicSettings: () => ({ data: { returnWindowDays: 2 } }),
}));

vi.mock("@/modules/account/components/ExchangeOrderModal", () => ({
  ExchangeOrderModal: () => null,
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

describe("OrderTrackingModule — Manual Order Status Without Shipment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows Order Delivered (not Preparing for Dispatch) when admin manually marks order delivered without a shipment", () => {
    mockUseOrderById.mockReturnValue({
      data: {
        _id: "ord_1",
        orderNumber: "OD-1001",
        status: "delivered",
        deliveredAt: "2026-12-24T12:00:00.000Z",
        createdAt: "2026-12-24T06:00:00.000Z",
        pricing: { total: 9251 },
        items: [{ name: "Helmet", quantity: 1 }],
      },
      isLoading: false,
      error: null,
    });
    mockUseOrderShipments.mockReturnValue({
      data: [],
      isLoading: false,
    });

    render(<OrderTrackingModule orderId="ord_1" />);

    expect(screen.getByText("Order Delivered")).toBeInTheDocument();
    expect(screen.queryByText(/Preparing for Dispatch/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Awaiting Courier Scan/i)).not.toBeInTheDocument();
    expect(
      screen.getAllByText("Delivered").some((el) => el.classList.contains("text-emerald-700"))
    ).toBe(true);
  });

  it("shows Order Cancelled (not Preparing for Dispatch) for cancelled orders without shipments", () => {
    mockUseOrderById.mockReturnValue({
      data: {
        _id: "ord_2",
        orderNumber: "OD-1002",
        status: "cancelled",
        cancelReason: "Customer requested cancellation",
        createdAt: "2026-12-24T06:00:00.000Z",
        pricing: { total: 4999 },
        items: [{ name: "Gloves", quantity: 1 }],
      },
      isLoading: false,
      error: null,
    });
    mockUseOrderShipments.mockReturnValue({
      data: [],
      isLoading: false,
    });

    render(<OrderTrackingModule orderId="ord_2" />);

    expect(screen.getByText("Order Cancelled")).toBeInTheDocument();
    expect(screen.getByText(/Customer requested cancellation/i)).toBeInTheDocument();
    expect(screen.queryByText(/Preparing for Dispatch/i)).not.toBeInTheDocument();
  });

  it("still shows Preparing for Dispatch for confirmed/processing orders without shipments", () => {
    mockUseOrderById.mockReturnValue({
      data: {
        _id: "ord_3",
        orderNumber: "OD-1003",
        status: "confirmed",
        createdAt: "2026-12-24T06:00:00.000Z",
        pricing: { total: 2999 },
        items: [{ name: "Balaclava", quantity: 1 }],
      },
      isLoading: false,
      error: null,
    });
    mockUseOrderShipments.mockReturnValue({
      data: [],
      isLoading: false,
    });

    render(<OrderTrackingModule orderId="ord_3" />);

    expect(screen.getByText("Preparing for Dispatch")).toBeInTheDocument();
  });

  it("shows DELIVERED on shipment card and timeline when admin manually marks order delivered despite stale shipment status", () => {
    mockUseOrderById.mockReturnValue({
      data: {
        _id: "ord_4",
        orderNumber: "OD-1004",
        status: "delivered",
        deliveredAt: "2026-12-25T10:00:00.000Z",
        createdAt: "2026-12-24T06:00:00.000Z",
        pricing: { total: 6500 },
        items: [{ name: "Jacket", quantity: 1 }],
      },
      isLoading: false,
      error: null,
    });
    mockUseOrderShipments.mockReturnValue({
      data: [
        {
          _id: "ship_4",
          shipmentType: "forward",
          provider: "manual",
          status: "SHIPMENT_CREATED",
          courierName: "Porter",
          awb: "PORTER-123",
          events: [],
        },
      ],
      isLoading: false,
    });

    render(<OrderTrackingModule orderId="ord_4" />);

    expect(screen.queryByText(/Packed & Awaiting Pickup/i)).not.toBeInTheDocument();
    expect(screen.getAllByText("DELIVERED").length).toBeGreaterThanOrEqual(1);
    expect(
      screen.getAllByText("Delivered").some((el) => el.classList.contains("text-emerald-700"))
    ).toBe(true);
  });
});
