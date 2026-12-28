"use client";

import React, { Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  ShoppingBagIcon,
  ExclamationTriangleIcon,
  ArrowPathRoundedSquareIcon,
  ArrowLeftIcon,
  XCircleIcon,
  ReceiptRefundIcon,
} from "@heroicons/react/24/outline";
import { useAdminOrderCounts } from "@/core/hooks/useAdminOrders";
import { useAuthStore } from "@/stores/useAuthStore";

interface OrdersNavTabsProps {
  className?: string;
}

const OrdersNavTabsInner: React.FC<OrdersNavTabsProps> = ({ className = "" }) => {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const statusParam = searchParams.get("status") || "";
  const { user } = useAuthStore();
  const { data: counts } = useAdminOrderCounts();

  const isCustomerCare = user?.role === "customer_care" || user?.role === "customer_support";
  const isAdminOnly = user?.role === "admin" || user?.role === "super_admin";
  const isCancelRequestsActive = pathname === "/admin/orders" && statusParam === "cancel_requested";
  const isCancelledOrdersActive = pathname === "/admin/orders" && statusParam === "cancelled";

  const allTabs = [
    {
      name: "Orders (Paid & COD)",
      href: "/admin/orders",
      icon: ShoppingBagIcon,
      count: counts?.activeCount,
      countColor: "bg-slate-100 text-slate-700",
      activeColor: "border-brand text-brand",
      isActive:
        (pathname === "/admin/orders" && !isCancelRequestsActive && !isCancelledOrdersActive) ||
        /^\/admin\/orders\/[0-9a-fA-F-]+$/.test(pathname),
      description: "Confirmed Customer Orders",
      hideForSupport: true,
    },
    {
      name: "Cancel Requests",
      href: "/admin/orders?status=cancel_requested",
      icon: XCircleIcon,
      count: counts?.cancelRequestCount,
      countColor: counts?.cancelRequestCount ? "bg-red-100 text-red-700 font-bold" : "bg-slate-100 text-slate-500",
      activeColor: "border-red-600 text-red-600",
      isActive: isCancelRequestsActive,
      description: "Pending Cancellation Approvals",
      hideForSupport: false,
    },
    {
      name: "Cancelled Orders",
      href: "/admin/orders?status=cancelled",
      icon: XCircleIcon,
      count: counts?.cancelledCount,
      countColor: counts?.cancelledCount ? "bg-slate-200 text-slate-800 font-bold" : "bg-slate-100 text-slate-500",
      activeColor: "border-slate-700 text-slate-900",
      isActive: isCancelledOrdersActive,
      description: "Approved & Staff-Cancelled Orders",
      hideForSupport: false,
    },
    {
      name: "Failed Transactions",
      href: "/admin/orders/failed",
      icon: ExclamationTriangleIcon,
      count: counts?.failedCount,
      countColor: counts?.failedCount ? "bg-red-100 text-red-700" : "bg-slate-100 text-slate-500",
      activeColor: "border-red-600 text-red-600",
      isActive: pathname === "/admin/orders/failed",
      description: "Abandoned & Gateway Failures",
      hideForSupport: false,
    },
    {
      name: "Exchange Requests",
      href: "/admin/orders/exchanges",
      icon: ArrowPathRoundedSquareIcon,
      count: counts?.exchangeCount,
      countColor: counts?.exchangeCount ? "bg-amber-100 text-amber-700 font-bold" : "bg-slate-100 text-slate-500",
      activeColor: "border-amber-600 text-amber-600",
      isActive: pathname === "/admin/orders/exchanges",
      description: "Size & Defect Swaps",
      hideForSupport: true,
    },
    {
      name: "Refunds",
      href: "/admin/orders/refunds",
      icon: ReceiptRefundIcon,
      count: undefined,
      countColor: "bg-emerald-100 text-emerald-700 font-bold",
      activeColor: "border-emerald-600 text-emerald-700",
      isActive: pathname === "/admin/orders/refunds",
      description: "Refund History Ledger",
      hideForSupport: true,
      adminOnly: true,
    },
  ];

  const visibleTabs = allTabs.filter((t: any) => {
    if (t.adminOnly && !isAdminOnly) return false;
    if (isCustomerCare && t.hideForSupport) return false;
    return true;
  });

  return (
    <div className={`admin-clay-card rounded-2xl font-sans ${className}`}>
      <div className="flex items-center justify-between overflow-x-auto px-2">
        <div className="flex">
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <Link
                key={tab.name}
                href={tab.href}
                className={`flex items-center gap-2.5 px-4 py-3 text-xs font-semibold tracking-tight whitespace-nowrap border-b-2 transition-all ${
                  tab.isActive
                    ? `${tab.activeColor} bg-zinc-50/70`
                    : "border-transparent text-zinc-500 hover:text-zinc-900 hover:border-zinc-300"
                }`}
              >
                <Icon className={`w-4 h-4 ${tab.isActive ? "" : "text-zinc-400"}`} />
                <span>{tab.name}</span>
                {tab.count !== undefined && tab.count > 0 && (
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${tab.countColor}`}>
                    {tab.count}
                  </span>
                )}
              </Link>
            );
          })}
        </div>

        {isCustomerCare && (
          <div className="pr-3">
            <Link
              href="/admin?tab=orders"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors"
            >
              <ArrowLeftIcon className="w-3.5 h-3.5" />
              <span>Back to Customer Care Hub</span>
            </Link>
          </div>
        )}
      </div>
    </div>
  );
};

export const OrdersNavTabs: React.FC<OrdersNavTabsProps> = (props) => (
  <Suspense fallback={<div className={`admin-clay-card rounded-2xl h-11 ${props.className || ""}`} />}>
    <OrdersNavTabsInner {...props} />
  </Suspense>
);
