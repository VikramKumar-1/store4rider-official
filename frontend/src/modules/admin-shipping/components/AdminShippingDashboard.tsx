"use client";

import React, { useState } from "react";
import { ShipmentListTable } from "./ShipmentListTable";
import { AdminLogisticsDashboard } from "./AdminLogisticsDashboard";
import { WarehouseManager } from "./WarehouseManager";
import { TruckIcon, TableCellsIcon, BuildingStorefrontIcon } from "@heroicons/react/24/outline";
import { useAdminLogisticsStats } from "@/core/hooks/useAdminDashboard";

export const AdminShippingDashboard = () => {
  const [activeTab, setActiveTab] = useState<"intake" | "shipments" | "warehouses">("intake");
  const { data: stats, isLoading } = useAdminLogisticsStats();

  return (
    <div className="flex flex-col gap-6">
      
      {/* Top Shipping Portal Header & Tab Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-zinc-200/80">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-950 tracking-[-0.025em]">
            Logistics &amp; Courier Fulfillment
          </h1>
        </div>

        {/* Tab Navigation */}
        <div className="inline-flex items-center gap-1 bg-white border border-zinc-200/80 p-1 rounded-xl w-fit shadow-[0_2px_6px_-1px_rgba(15,23,42,0.04)]">
          <button
            onClick={() => setActiveTab("intake")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold tracking-tight flex items-center gap-2 transition-colors cursor-pointer ${
              activeTab === "intake"
                ? "bg-zinc-900 text-white"
                : "text-zinc-600 hover:text-zinc-950 hover:bg-zinc-50"
            }`}
          >
            <TruckIcon className={`w-4 h-4 ${activeTab === "intake" ? "text-white" : "text-zinc-500"}`} />
            <span>Orders to Dispatch</span>
          </button>
          
          <button
            onClick={() => setActiveTab("shipments")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold tracking-tight flex items-center gap-2 transition-colors cursor-pointer ${
              activeTab === "shipments"
                ? "bg-zinc-900 text-white"
                : "text-zinc-600 hover:text-zinc-950 hover:bg-zinc-50"
            }`}
          >
            <TableCellsIcon className={`w-4 h-4 ${activeTab === "shipments" ? "text-white" : "text-zinc-500"}`} />
            <span>Carrier Shipments</span>
          </button>

          <button
            onClick={() => setActiveTab("warehouses")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold tracking-tight flex items-center gap-2 transition-colors cursor-pointer ${
              activeTab === "warehouses"
                ? "bg-zinc-900 text-white"
                : "text-zinc-600 hover:text-zinc-950 hover:bg-zinc-50"
            }`}
          >
            <BuildingStorefrontIcon className={`w-4 h-4 ${activeTab === "warehouses" ? "text-white" : "text-zinc-500"}`} />
            <span>Pickup Warehouses</span>
          </button>
        </div>
      </div>

      {/* Tab 1: Dispatch & Packing Queue */}
      {activeTab === "intake" && (
        <div className="animate-in fade-in duration-200">
          <AdminLogisticsDashboard />
        </div>
      )}

      {/* Tab 2: Courier Shipments Register & Sync */}
      {activeTab === "shipments" && (
        <div className="flex flex-col gap-4 animate-in fade-in duration-200">
          
          {/* Quick Carrier Operational Metrics */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
            <div className="admin-clay-card admin-clay-card-interactive p-4 rounded-2xl flex flex-col">
              <span className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider">Pending Fulfillment</span>
              <span className="text-xl sm:text-2xl font-semibold text-zinc-950 mt-1.5 font-mono tabular-nums">
                {isLoading ? "..." : stats?.overallPipeline?.pendingPackingTotal ?? stats?.overallPipeline?.pendingPacking ?? 0}
              </span>
            </div>
            <div className="admin-clay-card admin-clay-card-interactive p-4 rounded-2xl flex flex-col">
              <span className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider">In Transit</span>
              <span className="text-xl sm:text-2xl font-semibold text-sky-600 mt-1.5 font-mono tabular-nums">
                {isLoading ? "..." : stats?.overallPipeline?.inTransitTotal ?? stats?.overallPipeline?.inTransit ?? 0}
              </span>
            </div>
            <div className="admin-clay-card admin-clay-card-interactive p-4 rounded-2xl flex flex-col">
              <span className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider">Delivered Today</span>
              <span className="text-xl sm:text-2xl font-semibold text-emerald-600 mt-1.5 font-mono tabular-nums">
                {isLoading ? "..." : stats?.overallPipeline?.deliveredTodayTotal ?? stats?.overallPipeline?.deliveredToday ?? 0}
              </span>
            </div>
            <div className="admin-clay-card admin-clay-card-interactive p-4 rounded-2xl flex flex-col">
              <span className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider">NDR / Exceptions</span>
              <span className="text-xl sm:text-2xl font-semibold text-rose-600 mt-1.5 font-mono tabular-nums">
                {isLoading ? "..." : stats?.overallPipeline?.exceptionsTotal ?? stats?.overallPipeline?.exceptions ?? 0}
              </span>
            </div>
          </div>

          {/* Main Shipment Table */}
          <ShipmentListTable />
          
        </div>
      )}

      {/* Tab 3: Pickup Warehouses & Shiprocket Locations */}
      {activeTab === "warehouses" && (
        <div className="animate-in fade-in duration-200">
          <WarehouseManager />
        </div>
      )}

    </div>
  );
};
