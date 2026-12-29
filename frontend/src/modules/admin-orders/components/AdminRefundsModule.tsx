"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { formatPrice } from "@store4riders/shared-utils";
import { useAdminRefunds } from "@/core/hooks/useAdminOrders";
import { useAuthStore } from "@/stores/useAuthStore";
import { formatISTDate, formatISTTime } from "@/core/utils/istDate";
import {
  ArrowPathIcon,
  MagnifyingGlassIcon,
  ReceiptRefundIcon,
  ArrowTopRightOnSquareIcon,
  ShieldExclamationIcon,
} from "@heroicons/react/24/outline";
import { OrdersNavTabs } from "./OrdersNavTabs";
import { OrdersPaginationJump } from "./OrdersPaginationJump";

function getRefundStatusBadge(status: string) {
  const s = String(status || "").toLowerCase();
  if (s === "processed" || s === "completed" || s === "refunded") {
    return "bg-emerald-50 text-emerald-700 border-emerald-200";
  }
  if (s === "failed" || s === "rejected") {
    return "bg-red-50 text-red-700 border-red-200";
  }
  return "bg-amber-50 text-amber-800 border-amber-200";
}

export const AdminRefundsModule: React.FC = () => {
  const { user } = useAuthStore();
  const isAdmin = user?.role === "admin" || user?.role === "super_admin";

  const [page, setPage] = useState(1);
  const limit = 20;
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [gatewayFilter, setGatewayFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const { data, isLoading, isFetching, refetch, error } = useAdminRefunds({
    page,
    limit,
    search: debouncedSearch || undefined,
    gateway: gatewayFilter !== "all" ? gatewayFilter : undefined,
    status: statusFilter !== "all" ? statusFilter : undefined,
  });

  if (!isAdmin) {
    return (
      <div className="space-y-6">
        <OrdersNavTabs />
        <div className="bg-white border border-red-200 rounded-xl p-8 text-center space-y-2">
          <ShieldExclamationIcon className="w-8 h-8 text-red-600 mx-auto" />
          <h2 className="text-base font-bold text-neutral-900">Admin Access Required</h2>
          <p className="text-xs text-neutral-500">
            Refund history logs are restricted to Admin and Super Admin accounts.
          </p>
        </div>
      </div>
    );
  }

  const items = data?.items || [];
  const totalCount = data?.totalCount || 0;
  const totalPages = Math.max(1, data?.totalPages || Math.ceil(totalCount / limit));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-black text-neutral-900 uppercase flex items-center gap-2">
            <span>Refund History Logs</span>
            <span className="text-xs bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-full font-mono font-bold">
              {totalCount} Total
            </span>
          </h1>
          <p className="text-sm text-neutral-500 mt-1">
            Read-only ledger of all processed and pending gateway refunds across orders.
          </p>
        </div>

        <button
          type="button"
          onClick={() => refetch()}
          disabled={isFetching}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 hover:border-neutral-900 text-neutral-800 text-xs font-bold uppercase tracking-wider transition-colors shadow-2xs disabled:opacity-60 cursor-pointer shrink-0"
          title="Refresh refund history"
        >
          <ArrowPathIcon className={`w-4 h-4 ${isFetching ? "animate-spin text-brand" : "text-neutral-600"}`} />
          <span>{isFetching ? "Refreshing..." : "Refresh"}</span>
        </button>
      </div>

      {/* Navigation Tabs */}
      <OrdersNavTabs />

      {/* Search & Filters */}
      <div className="bg-white border border-neutral-200 rounded-xl p-4 flex flex-col md:flex-row gap-3 items-stretch md:items-center">
        <div className="relative flex-1">
          <MagnifyingGlassIcon className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Order #, Refund ID, Customer, or Reason..."
            className="w-full pl-9 pr-3 py-2 border border-neutral-300 rounded-lg text-xs focus:outline-none focus:border-brand"
          />
        </div>

        <select
          value={gatewayFilter}
          onChange={(e) => {
            setGatewayFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 border border-neutral-300 rounded-lg text-xs font-semibold bg-white focus:outline-none focus:border-brand"
        >
          <option value="all">All Gateways</option>
          <option value="payu">PayU</option>
          <option value="ccavenue">CCAvenue</option>
          <option value="snapmint">Snapmint</option>
          <option value="upi">UPI</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 border border-neutral-300 rounded-lg text-xs font-semibold bg-white focus:outline-none focus:border-brand"
        >
          <option value="all">All Statuses</option>
          <option value="processed">Processed</option>
          <option value="pending">Pending</option>
          <option value="failed">Failed</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden shadow-2xs">
        {error ? (
          <div className="p-8 text-center text-xs text-red-700 font-medium">
            Failed to load refund logs. Please click Refresh to try again.
          </div>
        ) : isLoading ? (
          <div className="p-10 flex items-center justify-center">
            <div className="w-8 h-8 border-4 border-brand border-t-transparent rounded-full animate-spin" />
          </div>
        ) : items.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <ReceiptRefundIcon className="w-10 h-10 text-neutral-300 mx-auto" />
            <div className="text-sm font-bold text-neutral-900">No Refund Logs Found</div>
            <p className="text-xs text-neutral-500">
              No recorded refunds match your current search or filter criteria.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-neutral-50 border-b border-neutral-200 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                  <th className="px-4 py-3">Date (IST)</th>
                  <th className="px-4 py-3">Order #</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Refund ID</th>
                  <th className="px-4 py-3">Gateway</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 text-xs">
                {items.map((ref, idx) => (
                  <tr
                    key={`${ref.paymentId}-${ref.refundId}-${idx}`}
                    className="hover:bg-neutral-50/70 transition-colors"
                  >
                    <td className="px-4 py-3 whitespace-nowrap text-neutral-700">
                      <div className="font-semibold">{formatISTDate(ref.createdAt)}</div>
                      <div className="text-[10px] text-neutral-400">{formatISTTime(ref.createdAt)}</div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <Link
                        href={`/admin/orders/${ref.orderId}`}
                        className="inline-flex items-center gap-1 font-mono font-bold text-brand hover:underline"
                      >
                        <span>#{ref.orderNumber}</span>
                        <ArrowTopRightOnSquareIcon className="w-3.5 h-3.5" />
                      </Link>
                    </td>
                    <td className="px-4 py-3 max-w-[190px]">
                      <div className="font-semibold text-neutral-900 truncate">{ref.customerName}</div>
                      {ref.customerEmail && (
                        <div className="text-[10px] text-neutral-500 truncate">{ref.customerEmail}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-neutral-800 whitespace-nowrap">
                      {ref.refundId || "—"}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-neutral-100 text-neutral-700 border border-neutral-200">
                        {ref.gateway || "—"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-black text-neutral-900 whitespace-nowrap">
                      {formatPrice(ref.amount)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${getRefundStatusBadge(
                          ref.status
                        )}`}
                      >
                        {ref.status || "processed"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-neutral-600 max-w-[260px]">
                      <p className="line-clamp-2 leading-snug">{ref.reason || "—"}</p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="px-4 py-3 bg-neutral-50 border-t border-neutral-200 flex items-center justify-between text-xs">
            <span className="text-neutral-500 font-medium">
              Page <strong className="text-neutral-900">{page}</strong> of{" "}
              <strong className="text-neutral-900">{totalPages}</strong> ({totalCount} records)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-md border border-neutral-300 bg-white font-bold text-neutral-700 hover:bg-neutral-100 disabled:opacity-40 cursor-pointer"
              >
                Previous
              </button>
              <OrdersPaginationJump
                page={page}
                totalPages={totalPages}
                onPageChange={setPage}
              />
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1.5 rounded-md border border-neutral-300 bg-white font-bold text-neutral-700 hover:bg-neutral-100 disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
