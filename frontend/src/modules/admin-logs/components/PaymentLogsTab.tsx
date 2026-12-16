"use client";

import React, { useState } from "react";
import { format } from "date-fns";
import { ChevronLeft, ChevronRight, Eye, X } from "lucide-react";
import { formatPrice } from "@store4riders/shared-utils";
import { IPaymentLogRecord, useAdminPaymentLogs } from "@/core/hooks/useSystemHealth";

const getPaymentStatusBadge = (status: string) => {
  switch (status?.toLowerCase()) {
    case "captured":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "failed":
      return "bg-red-50 text-red-700 border-red-200";
    case "refunded":
    case "partially_refunded":
      return "bg-amber-50 text-amber-700 border-amber-200";
    default:
      return "bg-slate-100 text-slate-600 border-slate-200";
  }
};

function deriveWebhookSummary(item: IPaymentLogRecord): {
  label: string;
  tone: string;
  detail: string;
} {
  const activity = Array.isArray(item.webhookActivity) ? item.webhookActivity : [];
  const latestWebhook = activity.find((ev) => ev.action.includes("WEBHOOK"));
  const loggedWebhookCount = Array.isArray(item.webhookEvents) ? item.webhookEvents.length : 0;
  const status = String(item.status || "").toLowerCase();
  const orderReason = String(item.orderFailureReason || "");

  if (latestWebhook) {
    const meta = latestWebhook.metadata || {};
    if (latestWebhook.action === "PAYMENT_WEBHOOK_ERROR") {
      return {
        label: "Webhook Rejected",
        tone: "bg-red-50 text-red-700 border-red-200",
        detail: latestWebhook.message,
      };
    }
    if (latestWebhook.action === "PAYMENT_WEBHOOK_DUPLICATE") {
      return {
        label: "Duplicate Webhook",
        tone: "bg-slate-100 text-slate-600 border-slate-200",
        detail: latestWebhook.message,
      };
    }
    if (meta.isCancelled) {
      return {
        label: "Cancelled by User",
        tone: "bg-amber-50 text-amber-700 border-amber-200",
        detail: meta.failureReason || latestWebhook.message,
      };
    }
    if (meta.isPending) {
      return {
        label: "Webhook: Pending",
        tone: "bg-amber-50 text-amber-700 border-amber-200",
        detail: latestWebhook.message,
      };
    }
    if (latestWebhook.status === "success") {
      return {
        label: "Webhook Captured",
        tone: "bg-emerald-50 text-emerald-700 border-emerald-200",
        detail: latestWebhook.message,
      };
    }
    return {
      label: "Webhook Failed",
      tone: "bg-red-50 text-red-700 border-red-200",
      detail: meta.failureReason || latestWebhook.message,
    };
  }

  if (loggedWebhookCount > 0) {
    return {
      label: `${loggedWebhookCount} Webhook Logged`,
      tone: "bg-emerald-50 text-emerald-700 border-emerald-200",
      detail: `Gateway sent ${loggedWebhookCount} webhook event(s).`,
    };
  }

  if (status === "captured" || status === "refunded" || status === "partially_refunded") {
    return {
      label: "Verified via S2S / Redirect",
      tone: "bg-blue-50 text-blue-700 border-blue-200",
      detail: "Captured without an async webhook ID (verified directly via callback/S2S or legacy import).",
    };
  }

  if (orderReason.toLowerCase().includes("expired (30m)") || String(item.orderStatus || "") === "failed") {
    return {
      label: "No Webhook Received",
      tone: "bg-amber-50 text-amber-700 border-amber-200",
      detail:
        orderReason ||
        "Gateway did not send any webhook within 30 minutes; customer likely exited before completing payment.",
    };
  }

  return {
    label: "Awaiting Webhook",
    tone: "bg-slate-100 text-slate-600 border-slate-200",
    detail: "Payment session initiated; waiting for gateway callback or webhook.",
  };
}

export function PaymentLogsTab({ enabled }: { enabled: boolean }) {
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState("");
  const [gatewayFilter, setGatewayFilter] = useState("");
  const [selectedLog, setSelectedLog] = useState<IPaymentLogRecord | null>(null);
  const limit = 20;
  const { data, isLoading } = useAdminPaymentLogs(page, limit, enabled, {
    status: statusFilter || undefined,
    gateway: gatewayFilter || undefined,
  });

  const logs = data?.items || [];
  const totalCount = data?.totalCount || 0;
  const totalPages = data?.totalPages || 1;

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Payment Gateway Transactions</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Recent PayU, CCAvenue, Snapmint, and UPI attempts with webhook verification trail and failure reasons.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by gateway"
            value={gatewayFilter}
            onChange={(e) => {
              setGatewayFilter(e.target.value);
              setPage(1);
            }}
            className="text-xs bg-white border border-slate-300 rounded-md px-2.5 py-1.5 text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand/20"
          >
            <option value="">All Gateways</option>
            <option value="payu">PayU</option>
            <option value="ccavenue">CCAvenue</option>
            <option value="snapmint">Snapmint</option>
            <option value="upi">UPI</option>
          </select>
          <select
            aria-label="Filter by payment status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="text-xs bg-white border border-slate-300 rounded-md px-2.5 py-1.5 text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand/20"
          >
            <option value="">All Statuses</option>
            <option value="created">Created</option>
            <option value="pending">Pending</option>
            <option value="captured">Captured</option>
            <option value="failed">Failed</option>
            <option value="refunded">Refunded</option>
            <option value="partially_refunded">Partially Refunded</option>
          </select>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
              <th className="py-3 px-4">Timestamp</th>
              <th className="py-3 px-4">Gateway</th>
              <th className="py-3 px-4">Order Ref</th>
              <th className="py-3 px-4">Gateway Txn ID</th>
              <th className="py-3 px-4">Amount</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4">Webhook Activity</th>
              <th className="py-3 px-4">Reason / Trail</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {isLoading ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-slate-500">
                  Loading payment logs...
                </td>
              </tr>
            ) : logs.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-slate-500">
                  No payment transactions found.
                </td>
              </tr>
            ) : (
              logs.map((item) => {
                const webhookSummary = deriveWebhookSummary(item);
                const showOrderStatusHint =
                  item.orderStatus &&
                  item.orderStatus.toLowerCase() === "failed" &&
                  item.status.toLowerCase() === "created";
                return (
                  <tr
                    key={item._id || item.id || item.gatewayOrderId}
                    onClick={() => setSelectedLog(item)}
                    className="hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                      {format(new Date(item.createdAt), "dd MMM yyyy, hh:mm:ss a")}
                    </td>
                    <td className="py-3 px-4 font-semibold uppercase text-slate-800">
                      {item.gateway}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                      {item.orderNumber || item.orderId}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-500 whitespace-nowrap">
                      {item.gatewayPaymentId || item.gatewayOrderId}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                      {formatPrice(item.amount || 0)}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-col items-start gap-1">
                        <span
                          className={`px-2 py-0.5 text-[10px] font-semibold uppercase rounded border ${getPaymentStatusBadge(
                            item.status
                          )}`}
                        >
                          {item.status}
                        </span>
                        {showOrderStatusHint && (
                          <span className="text-[10px] text-red-600 font-medium">
                            Order: Failed
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 text-[10px] font-semibold rounded border ${webhookSummary.tone}`}
                      >
                        {webhookSummary.label}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-600 max-w-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`line-clamp-2 ${
                            item.orderFailureReason ? "text-red-600 font-medium" : "text-slate-600"
                          }`}
                          title={item.orderFailureReason || webhookSummary.detail}
                        >
                          {item.orderFailureReason || webhookSummary.detail}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedLog(item);
                          }}
                          className="shrink-0 inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100 cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                          Trail
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/60 flex items-center justify-between text-xs text-slate-600">
        <div>
          {totalCount > 0
            ? `Showing ${(page - 1) * limit + 1} – ${Math.min(page * limit, totalCount)} of ${totalCount}`
            : "0 transactions"}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-slate-300 rounded-md font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Prev
          </button>
          <span className="font-medium text-slate-700">
            Page {page} of {Math.max(1, totalPages)}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-slate-300 rounded-md font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            Next
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {selectedLog && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end"
          onClick={() => setSelectedLog(null)}
        >
          <div
            className="w-full max-w-lg bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Payment & Webhook Trail — {selectedLog.orderNumber || selectedLog.orderId}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedLog.gateway.toUpperCase()} · {formatPrice(selectedLog.amount || 0)}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close drawer"
                onClick={() => setSelectedLog(null)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 text-xs">
              {(() => {
                const summary = deriveWebhookSummary(selectedLog);
                return (
                  <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Webhook Verdict
                      </span>
                      <span className={`px-2 py-0.5 text-[10px] font-semibold rounded border ${summary.tone}`}>
                        {summary.label}
                      </span>
                    </div>
                    <p className="text-slate-700 leading-relaxed">
                      {selectedLog.orderFailureReason || summary.detail}
                    </p>
                  </div>
                );
              })()}

              <div className="grid grid-cols-2 gap-3 p-3.5 rounded-lg border border-slate-200">
                <div>
                  <div className="text-[10px] uppercase text-slate-400 font-semibold">Order Ref</div>
                  <div className="font-mono text-slate-800 mt-0.5">
                    {selectedLog.orderNumber || selectedLog.orderId}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-slate-400 font-semibold">Order / Payment Status</div>
                  <div className="text-slate-800 mt-0.5 font-semibold uppercase">
                    {selectedLog.orderStatus || "—"} / {selectedLog.status}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-slate-400 font-semibold">Gateway Order ID</div>
                  <div className="font-mono text-slate-800 mt-0.5 break-all">
                    {selectedLog.gatewayOrderId || "—"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-slate-400 font-semibold">Gateway Payment ID</div>
                  <div className="font-mono text-slate-800 mt-0.5 break-all">
                    {selectedLog.gatewayPaymentId || "Not received"}
                  </div>
                </div>
              </div>

              <div>
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                  Gateway & Webhook Events ({selectedLog.webhookActivity?.length || 0})
                </h4>
                {selectedLog.webhookActivity && selectedLog.webhookActivity.length > 0 ? (
                  <div className="space-y-2.5">
                    {selectedLog.webhookActivity.map((ev, idx) => (
                      <div
                        key={`${ev.action}-${ev.createdAt}-${idx}`}
                        className="p-3 rounded-lg border border-slate-200 bg-white space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-800">{ev.action}</span>
                          <span className="font-mono text-[11px] text-slate-500">
                            {format(new Date(ev.createdAt), "dd MMM, hh:mm:ss a")}
                          </span>
                        </div>
                        <p className="text-slate-700">{ev.message}</p>
                        {ev.metadata && Object.keys(ev.metadata).length > 0 && (
                          <pre className="text-[11px] bg-slate-50 border border-slate-200 rounded p-2 overflow-x-auto text-slate-600">
                            {JSON.stringify(ev.metadata, null, 2)}
                          </pre>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-3.5 rounded-lg border border-dashed border-slate-300 text-slate-500">
                    No separate webhook audit logs recorded for this transaction.
                    {Array.isArray(selectedLog.webhookEvents) && selectedLog.webhookEvents.length > 0 && (
                      <div className="mt-2 font-mono text-[11px] text-slate-700">
                        Claimed Event IDs: {selectedLog.webhookEvents.join(", ")}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
