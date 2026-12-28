"use client";

import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/stores/useAuthStore";
import { isTokenExpiringSoon, refreshAccessToken } from "@/core/api/client";

/**
 * Event-driven SSE hook for real-time customer order status & shipment updates.
 * Zero polling and zero idle DB queries — backend pushes instantaneously when
 * Admin packs, ships, cancels, approves/rejects a cancel request, or updates a shipment.
 */
export function useOrderLiveStream(orderId: string, enabled: boolean) {
  const queryClient = useQueryClient();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const eventSourceRef = useRef<EventSource | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!enabled || !orderId || !isAuthenticated || typeof window === "undefined" || typeof EventSource === "undefined") {
      return;
    }

    const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";
    let isMounted = true;
    let reconnectAttempt = 0;
    let lastConnectAttemptAt = 0;

    const scheduleReconnect = (forceRefresh = false) => {
      if (!isMounted || reconnectTimerRef.current) return;
      const delayMs = Math.min(30000, 5000 * Math.pow(2, Math.min(reconnectAttempt, 3)));
      reconnectAttempt += 1;
      reconnectTimerRef.current = setTimeout(() => {
        reconnectTimerRef.current = null;
        void connect(forceRefresh);
      }, delayMs);
    };

    const connect = async (forceRefresh = false) => {
      if (!isMounted) return;
      const {
        isAuthenticated: authed,
        token: currentToken,
        lastTokenRefreshAt,
      } = useAuthStore.getState();
      if (!authed) return;

      let activeToken = currentToken;
      if (forceRefresh || !currentToken || isTokenExpiringSoon(currentToken, lastTokenRefreshAt)) {
        try {
          activeToken = await refreshAccessToken("customer");
        } catch {
          if (useAuthStore.getState().isAuthenticated) {
            scheduleReconnect(false);
          }
          return;
        }
      }

      if (!isMounted || !useAuthStore.getState().isAuthenticated) return;

      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }

      lastConnectAttemptAt = Date.now();
      const streamUrl = `${API_URL}/orders/${encodeURIComponent(orderId)}/stream${
        activeToken ? `?token=${encodeURIComponent(activeToken)}` : ""
      }`;

      try {
        const es = new EventSource(streamUrl, { withCredentials: true });
        eventSourceRef.current = es;

        const handleOrderUpdate = () => {
          queryClient.invalidateQueries({ queryKey: ["order", orderId] });
          queryClient.invalidateQueries({ queryKey: ["shipments", "order", orderId] });
          queryClient.invalidateQueries({ queryKey: ["orders"] });
        };

        es.addEventListener("order_update", handleOrderUpdate);

        es.onopen = () => {
          reconnectAttempt = 0;
        };

        es.onerror = () => {
          if (es.readyState === EventSource.CLOSED) {
            es.close();
            eventSourceRef.current = null;
            const lastRefreshAt = useAuthStore.getState().lastTokenRefreshAt || 0;
            const failedQuickly =
              Date.now() - lastConnectAttemptAt < 15000 && Date.now() - lastRefreshAt > 20000;
            scheduleReconnect(failedQuickly);
          }
        };
      } catch {
        // Graceful degrade if EventSource unavailable
      }
    };

    void connect(false);

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        queryClient.invalidateQueries({ queryKey: ["order", orderId] });
        queryClient.invalidateQueries({ queryKey: ["shipments", "order", orderId] });
        if (!eventSourceRef.current || eventSourceRef.current.readyState === EventSource.CLOSED) {
          void connect(false);
        }
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      isMounted = false;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
    };
  }, [orderId, enabled, isAuthenticated, queryClient]);
}
