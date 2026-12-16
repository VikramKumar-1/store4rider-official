import { apiClient } from "@/core/api/client";

export interface CheckoutClientErrorPayload {
  step: "place_order" | "gateway_redirect" | "verify_payment" | "upi_init" | "checkout_error";
  paymentMethod?: string;
  orderNumber?: string;
  errorMessage: string;
  statusCode?: number;
}

/**
 * Fire-and-forget reporter for customer-side checkout/payment failures.
 * Never throws or blocks checkout UX.
 */
export function reportCheckoutClientError(payload: CheckoutClientErrorPayload): void {
  try {
    if (typeof window === "undefined") return;
    const message = String(payload.errorMessage || "Unknown checkout error")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 280);
    if (!message) return;

    const device = window.innerWidth < 768 ? "mobile" : "desktop";

    void apiClient
      .post("/orders/client-error", {
        step: payload.step,
        ...(payload.paymentMethod ? { paymentMethod: String(payload.paymentMethod).slice(0, 40) } : {}),
        ...(payload.orderNumber ? { orderNumber: String(payload.orderNumber).slice(0, 80) } : {}),
        errorMessage: message,
        ...(typeof payload.statusCode === "number" ? { statusCode: payload.statusCode } : {}),
        device,
      })
      .catch(() => {});
  } catch {
    // Never interrupt checkout flow
  }
}
