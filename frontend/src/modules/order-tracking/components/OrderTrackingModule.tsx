"use client";

import React from "react";
import Link from "next/link";
import { useOrderById } from "@/core/hooks/useOrderById";
import { useOrderShipments } from "@/core/hooks/useShipments";
import { ShipmentInfoCard } from "./ShipmentInfoCard";
import { TrackingTimeline } from "./TrackingTimeline";
import { format } from "date-fns";
import {
  CheckCircleIcon,
  XCircleIcon,
  TruckIcon,
  ArchiveBoxIcon,
  ClockIcon,
} from "@heroicons/react/24/solid";
import { formatPrice, getExchangeWindowStatus, isOrderItemExchangeEligible } from "@store4riders/shared-utils";
import { toast } from "sonner";
import { apiClient } from "@/core/api/client";
import { usePublicSettings } from "@/core/hooks/usePaymentSettings";
import { ExchangeOrderModal } from "@/modules/account/components/ExchangeOrderModal";

const OrderActionsRow = ({ order }: { order: any }) => {
  const [isDownloadingInvoice, setIsDownloadingInvoice] = React.useState(false);
  const { data: publicSettings } = usePublicSettings({ staleTime: 60000 });
  const [isExchangeModalOpen, setIsExchangeModalOpen] = React.useState(false);

  const handleDownloadInvoice = async () => {
    try {
      setIsDownloadingInvoice(true);
      toast.loading("Generating tax invoice...", { id: "tracking-invoice" });
      const res = await apiClient.get(`/orders/${order._id || order.id}/invoice`);
      if (res.data?.data?.invoiceUrl) {
        window.open(res.data.data.invoiceUrl, "_blank");
        toast.success("Invoice opened in new tab!", { id: "tracking-invoice" });
      } else {
        toast.error("Failed to generate invoice", { id: "tracking-invoice" });
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Error generating invoice", { id: "tracking-invoice" });
    } finally {
      setIsDownloadingInvoice(false);
    }
  };

  const configuredExchangeDays =
    typeof publicSettings?.returnWindowDays === "number" ? publicSettings.returnWindowDays : undefined;
  const exchangeWindowStatus = getExchangeWindowStatus(
    order?.deliveredAt || order?.updatedAt,
    configuredExchangeDays
  );

  const hasExchangeableItems =
    Array.isArray(order?.items) &&
    order.items.some((item: any) => isOrderItemExchangeEligible(item));

  return (
    <>
      <div className="mt-6 flex flex-wrap gap-4 border-t border-neutral-100 pt-6">
        <button
          type="button"
          onClick={handleDownloadInvoice}
          disabled={isDownloadingInvoice}
          className="px-4 py-2 border border-neutral-300 text-neutral-800 text-xs font-bold uppercase rounded hover:bg-neutral-50 transition-colors disabled:opacity-50 cursor-pointer"
        >
          {isDownloadingInvoice ? "Generating..." : "Download Invoice"}
        </button>

        {order.status === "delivered" &&
          hasExchangeableItems &&
          (exchangeWindowStatus.allowed ? (
            <button
              type="button"
              onClick={() => setIsExchangeModalOpen(true)}
              className="px-4 py-2 bg-neutral-900 text-white text-xs font-bold uppercase rounded hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              Request Exchange
            </button>
          ) : exchangeWindowStatus.reason === "expired" ? (
            <span className="px-4 py-2 bg-neutral-100 text-neutral-500 border border-neutral-200 text-xs font-bold uppercase rounded">
              Exchange Closed ({configuredExchangeDays}d)
            </span>
          ) : null)}
      
      {order.status === "return_requested" && (
        <span className="px-4 py-2 bg-orange-100 text-orange-800 text-xs font-bold uppercase rounded">
          Exchange Pending Approval
        </span>
      )}
      {order.status === "return_approved" && (
        <span className="px-4 py-2 bg-purple-100 text-purple-800 text-xs font-bold uppercase rounded">
          Exchange Approved - Pickup Scheduled
        </span>
      )}
      {order.status === "returned" && (
        <span className="px-4 py-2 bg-green-100 text-green-800 text-xs font-bold uppercase rounded">
          Exchange Completed
        </span>
      )}
      </div>

      <ExchangeOrderModal
        isOpen={isExchangeModalOpen}
        onClose={() => setIsExchangeModalOpen(false)}
        order={order}
      />
    </>
  );
};

export const OrderTrackingModule = ({ orderId }: { orderId: string }) => {
  const { data: order, isLoading: isOrderLoading, error: orderError } = useOrderById(orderId, {
    refetchInterval: false,
  });
  const orderStatusLower = String((order as any)?.status || "").toLowerCase();
  const { data: shipments, isLoading: isShipmentsLoading } = useOrderShipments(orderId, {
    enabled: !["pending_payment", "failed"].includes(orderStatusLower),
    refetchInterval: false,
  });

  if (isOrderLoading || isShipmentsLoading) {
    return (
      <div className="max-w-[1200px] mx-auto px-4 py-10 animate-pulse">
        <div className="h-8 bg-neutral-200 w-1/4 mb-6" />
        <div className="h-24 bg-neutral-100 mb-8" />
        <div className="flex flex-col lg:flex-row gap-8">
          <div className="w-full lg:w-1/3 h-96 bg-neutral-100" />
          <div className="w-full lg:w-2/3 h-96 bg-neutral-100" />
        </div>
      </div>
    );
  }

  if (orderError || !order) {
    return (
      <div className="max-w-[1200px] mx-auto px-4 py-20 text-center">
        <h2 className="text-2xl font-bold text-neutral-900 mb-4">Order Not Found</h2>
        <p className="text-neutral-500 mb-8">We couldn't find tracking information for this order.</p>
        <Link href="/account/orders" className="bg-brand text-white px-6 py-3 font-bold text-sm uppercase">
          Back to Orders
        </Link>
      </div>
    );
  }

  // Exclude cancelled/failed forward shipments unless the order itself is cancelled
  const allForwardShipments = shipments?.filter(s => s.shipmentType === "forward") || [];
  const activeForwardShipments = allForwardShipments.filter(
    s => !["CANCELLED", "FAILED"].includes(String(s.status || "").toUpperCase())
  );
  const forwardShipments =
    activeForwardShipments.length > 0 || orderStatusLower !== "cancelled"
      ? activeForwardShipments
      : allForwardShipments;

  const isDeliveredOrExchange = [
    "delivered",
    "return_requested",
    "return_approved",
    "return_picked",
    "returned",
  ].includes(orderStatusLower);
  const deliveredAtRaw = (order as any).deliveredAt;
  const deliveredAtDate = deliveredAtRaw ? new Date(deliveredAtRaw) : null;
  const hasValidDeliveredAt = Boolean(deliveredAtDate && !Number.isNaN(deliveredAtDate.getTime()));
  const formattedDeliveredAt = hasValidDeliveredAt && deliveredAtDate
    ? format(deliveredAtDate, "dd MMM yyyy, hh:mm a")
    : null;
  const fallbackTimestamp = deliveredAtRaw || (order as any).updatedAt || order.createdAt || new Date();

  const renderNoShipmentState = () => {
    if (isDeliveredOrExchange) {
      const heading =
        orderStatusLower === "returned"
          ? "Order Delivered · Exchange Completed"
          : ["return_requested", "return_approved", "return_picked"].includes(orderStatusLower)
          ? "Order Delivered · Exchange In Progress"
          : "Order Delivered";
      const description = formattedDeliveredAt
        ? `Your order was delivered on ${formattedDeliveredAt}.`
        : "Your order has been delivered.";

      return (
        <div className="space-y-6">
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl shadow-xs p-6 flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="w-12 h-12 bg-emerald-100 rounded-full flex items-center justify-center shrink-0">
              <CheckCircleIcon className="w-7 h-7 text-emerald-600" />
            </div>
            <div>
              <h3 className="font-bold text-lg text-emerald-900 uppercase">{heading}</h3>
              <p className="text-sm text-emerald-800 mt-0.5">{description}</p>
            </div>
          </div>
          <TrackingTimeline
            events={[
              {
                status: "DELIVERED",
                description,
                timestamp: fallbackTimestamp,
              } as any,
            ]}
            currentStatus={"DELIVERED" as any}
            orderCreatedAt={order.createdAt || new Date()}
          />
        </div>
      );
    }

    if (orderStatusLower === "shipped") {
      return (
        <div className="space-y-6">
          <div className="bg-indigo-50 border border-indigo-200 rounded-xl shadow-xs p-6 flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="w-12 h-12 bg-indigo-100 rounded-full flex items-center justify-center shrink-0">
              <TruckIcon className="w-6 h-6 text-indigo-600" />
            </div>
            <div>
              <h3 className="font-bold text-lg text-indigo-900 uppercase">Order Shipped</h3>
              <p className="text-sm text-indigo-800 mt-0.5">
                Your order has been dispatched. Courier tracking details have not been added for this shipment yet.
              </p>
            </div>
          </div>
          <TrackingTimeline
            events={[
              {
                status: "IN_TRANSIT",
                description: "Order marked as shipped.",
                timestamp: (order as any).updatedAt || order.createdAt || new Date(),
              } as any,
            ]}
            currentStatus={"IN_TRANSIT" as any}
            orderCreatedAt={order.createdAt || new Date()}
          />
        </div>
      );
    }

    if (orderStatusLower === "packed") {
      return (
        <div className="space-y-6">
          <div className="bg-blue-50 border border-blue-200 rounded-xl shadow-xs p-6 flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="w-12 h-12 bg-blue-100 rounded-full flex items-center justify-center shrink-0">
              <ArchiveBoxIcon className="w-6 h-6 text-blue-600" />
            </div>
            <div>
              <h3 className="font-bold text-lg text-blue-900 uppercase">Packed & Ready to Ship</h3>
              <p className="text-sm text-blue-800 mt-0.5">
                Your order is packed and awaiting courier pickup. Tracking details will appear once assigned.
              </p>
            </div>
          </div>
          <TrackingTimeline
            events={[
              {
                status: "READY_TO_SHIP",
                description: "Order packed and ready for dispatch.",
                timestamp: (order as any).updatedAt || order.createdAt || new Date(),
              } as any,
            ]}
            currentStatus={"READY_TO_SHIP" as any}
            orderCreatedAt={order.createdAt || new Date()}
          />
        </div>
      );
    }

    if (orderStatusLower === "cancelled") {
      return (
        <div className="bg-white border border-red-200 rounded-xl shadow-sm p-10 text-center flex flex-col items-center">
          <div className="w-16 h-16 bg-red-50 rounded-full flex items-center justify-center mb-4">
            <XCircleIcon className="w-9 h-9 text-red-600" />
          </div>
          <h3 className="font-bold text-lg text-red-900 uppercase mb-2">Order Cancelled</h3>
          <p className="text-neutral-600 max-w-md">
            {(order as any).cancelReason
              ? `This order was cancelled. Reason: ${(order as any).cancelReason}`
              : "This order has been cancelled and will not be dispatched."}
          </p>
        </div>
      );
    }

    if (orderStatusLower === "refunded") {
      return (
        <div className="bg-white border border-purple-200 rounded-xl shadow-sm p-10 text-center flex flex-col items-center">
          <div className="w-16 h-16 bg-purple-50 rounded-full flex items-center justify-center mb-4">
            <CheckCircleIcon className="w-9 h-9 text-purple-600" />
          </div>
          <h3 className="font-bold text-lg text-purple-900 uppercase mb-2">Order Refunded</h3>
          <p className="text-neutral-600 max-w-md">
            This order has been refunded and no shipment is active.
          </p>
        </div>
      );
    }

    if (orderStatusLower === "failed") {
      return (
        <div className="bg-white border border-red-200 rounded-xl shadow-sm p-10 text-center flex flex-col items-center">
          <div className="w-16 h-16 bg-red-50 rounded-full flex items-center justify-center mb-4">
            <XCircleIcon className="w-9 h-9 text-red-600" />
          </div>
          <h3 className="font-bold text-lg text-red-900 uppercase mb-2">Payment Failed</h3>
          <p className="text-neutral-600 max-w-md">
            Payment could not be completed for this order, so no shipment has been created.
          </p>
        </div>
      );
    }

    if (orderStatusLower === "pending_payment") {
      return (
        <div className="bg-white border border-amber-200 rounded-xl shadow-sm p-10 text-center flex flex-col items-center">
          <div className="w-16 h-16 bg-amber-50 rounded-full flex items-center justify-center mb-4">
            <ClockIcon className="w-9 h-9 text-amber-600" />
          </div>
          <h3 className="font-bold text-lg text-amber-900 uppercase mb-2">Awaiting Payment</h3>
          <p className="text-neutral-600 max-w-md">
            Complete your payment to confirm this order. Dispatch will begin once payment is verified.
          </p>
        </div>
      );
    }

    return (
      <div className="bg-white border border-neutral-200 shadow-sm p-10 text-center flex flex-col items-center">
        <div className="w-16 h-16 bg-neutral-100 rounded-full flex items-center justify-center mb-4">
          <svg className="w-8 h-8 text-neutral-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4" />
          </svg>
        </div>
        <h3 className="font-bold text-lg text-neutral-900 uppercase mb-2">Preparing for Dispatch</h3>
        <p className="text-neutral-500 max-w-md">Your order is currently being processed. Tracking details will appear here once the shipment is assigned to a courier.</p>
      </div>
    );
  };

  return (
    <div className="bg-neutral-50 min-h-screen pb-20">
      <div className="bg-white border-b border-neutral-200 py-6 mb-8">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6">
          <Link href="/account/orders" className="text-xs font-bold text-neutral-500 hover:text-brand uppercase mb-4 inline-block">
            ← Back to Orders
          </Link>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="font-sans font-black text-2xl md:text-3xl text-neutral-900 uppercase tracking-tight">
                Track Order
              </h1>
              <p className="text-sm text-neutral-500 font-medium mt-1 tabular-nums slashed-zero">
                Order #{order.orderNumber || order.id || (order as any)._id} • {order.items?.length || 0} {(order.items?.length || 0) === 1 ? "item" : "items"}
              </p>
            </div>
            <div className="text-right">
              <span className="block text-xs font-bold text-neutral-500 uppercase">Order Total</span>
              <span className="font-sans font-black text-xl text-neutral-900">{formatPrice(order.pricing?.total || 0)}</span>
            </div>
          </div>
          
          <OrderActionsRow order={order} />
        </div>
      </div>

      <div className="max-w-[1200px] mx-auto px-4 sm:px-6">
        {forwardShipments.length === 0 ? (
          renderNoShipmentState()
        ) : (
          forwardShipments.map((shipment, index) => {
            const rawShipmentStatus = String(shipment.status || "").toUpperCase();
            const isShipmentAlreadyRtoOrCancelled = [
              "CANCELLED",
              "RTO_INITIATED",
              "RTO_IN_TRANSIT",
              "RTO_DELIVERED",
              "LOST",
              "DAMAGED",
            ].includes(rawShipmentStatus);

            let effectiveStatus = shipment.status;
            let effectiveEvents = shipment.events || [];
            if (isDeliveredOrExchange && rawShipmentStatus !== "DELIVERED") {
              effectiveStatus = "DELIVERED" as any;
              const hasDeliveredEvent = effectiveEvents.some((ev: any) =>
                /\bdelivered\b/i.test(`${ev?.status || ""} ${ev?.providerStatus || ""} ${ev?.description || ""}`)
              );
              if (!hasDeliveredEvent) {
                effectiveEvents = [
                  ...effectiveEvents,
                  {
                    status: "DELIVERED",
                    description: formattedDeliveredAt
                      ? `Order marked as delivered on ${formattedDeliveredAt}.`
                      : "Order marked as delivered.",
                    timestamp: fallbackTimestamp,
                  } as any,
                ];
              }
            } else if (orderStatusLower === "cancelled" && !isShipmentAlreadyRtoOrCancelled) {
              effectiveStatus = "CANCELLED" as any;
            }

            const effectiveShipment =
              effectiveStatus !== shipment.status ? { ...shipment, status: effectiveStatus } : shipment;

            return (
              <div key={shipment.id || String(shipment._id) || index} className="mb-12">
                {forwardShipments.length > 1 && (
                  <h2 className="font-bold text-lg text-neutral-800 uppercase mb-4">Package {index + 1}</h2>
                )}
                <ShipmentInfoCard shipment={effectiveShipment} />
                <TrackingTimeline
                  events={effectiveEvents}
                  currentStatus={effectiveStatus}
                  orderCreatedAt={order.createdAt || new Date()}
                />
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
