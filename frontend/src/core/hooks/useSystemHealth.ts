import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/core/api/client";
import { ILiveFlowsReport, IPaginatedResponse, ISystemHealthReport } from "@store4riders/shared-types";

export interface IPaymentWebhookActivityItem {
  action: string;
  severity: string;
  status: string;
  message: string;
  metadata?: Record<string, any>;
  ip?: string;
  requestId?: string;
  createdAt: string;
}

export interface IPaymentLogRecord {
  _id?: string;
  id?: string;
  orderId: string;
  orderNumber?: string;
  orderStatus?: string;
  orderFailureReason?: string;
  status: string;
  amount: number;
  gatewayOrderId: string;
  gatewayPaymentId?: string;
  method: string;
  gateway: string;
  paymentPurpose?: string;
  webhookEvents?: string[];
  webhookActivity?: IPaymentWebhookActivityItem[];
  createdAt: string;
}

export function useSystemHealth(enabled = true) {
  return useQuery<ISystemHealthReport>({
    queryKey: ["admin", "system-health"],
    queryFn: async () => {
      const response = await apiClient.get("/admin/system-health");
      return response.data.data;
    },
    enabled,
    staleTime: 10000,
    refetchOnWindowFocus: false,
  });
}

export function useAdminPaymentLogs(
  page = 1,
  limit = 20,
  enabled = true,
  filters?: { status?: string; gateway?: string }
) {
  const status = filters?.status || "";
  const gateway = filters?.gateway || "";
  return useQuery<IPaginatedResponse<IPaymentLogRecord>>({
    queryKey: ["admin", "payment-logs", page, limit, status, gateway],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(limit),
      });
      if (status) params.set("status", status);
      if (gateway) params.set("gateway", gateway);
      const response = await apiClient.get(`/admin/payment-logs?${params.toString()}`);
      return response.data.data;
    },
    enabled,
    placeholderData: (prev) => prev,
    staleTime: 15000,
    refetchOnWindowFocus: false,
  });
}

export function useLiveFlows(enabled = true) {
  return useQuery<ILiveFlowsReport>({
    queryKey: ["admin", "live-flows"],
    queryFn: async () => {
      const response = await apiClient.get("/admin/live-flows");
      return response.data.data;
    },
    enabled,
    staleTime: 15000,
    refetchOnWindowFocus: false,
  });
}
