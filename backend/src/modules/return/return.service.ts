import mongoose from "mongoose";
import { AppError, ForbiddenError, ValidationError } from "../../core/errors/AppError";
import { getOrderItemExchangeEligibility } from "@store4riders/shared-utils";
import { ReturnRepository } from "./return.repository";
import { IReturn } from "./return.model";
import { logger } from "../../core/utils/logger";
import { PayuPayoutProvider } from "../../core/payout/PayuPayoutProvider";

export class ReturnService {
  
  /**
   * Called by the Customer from the Frontend to initiate a Return.
   */
  static async createReturnRequest(data: any): Promise<IReturn> {
    const { OrderRepository } = await import("../order/order.repository");
    const order = await OrderRepository.findById(data.orderId);
    
    if (!order) {
      throw new AppError("Order not found", 404);
    }

    if (!data.userId || !order.userId || String(order.userId) !== String(data.userId)) {
      throw new ForbiddenError("You do not have permission to request a return for this order");
    }

    if (Array.isArray(data.items) && data.items.length > 0 && Array.isArray(order.items)) {
      const { ProductRepository } = await import("../product/product.repository");
      for (const reqItem of data.items) {
        const matchedOrderItem = order.items.find(
          (oi: any) =>
            String(oi.productId) === String(reqItem.productId) ||
            (reqItem.sku && oi.sku && String(oi.sku).toLowerCase() === String(reqItem.sku).toLowerCase())
        );
        const target = matchedOrderItem || reqItem;
        let product: any;
        try {
          if (target?.productId) {
            product = await ProductRepository.findById(String(target.productId));
          }
          if (!product && target?.sku) {
            const bySku = await ProductRepository.findBySkus([String(target.sku)]);
            product = bySku?.[0];
          }
        } catch {
          // Fallback to order item snapshot metadata
        }
        const eligibility = getOrderItemExchangeEligibility(target, product);
        if (!eligibility.eligible) {
          throw new ValidationError(
            `${target?.name || "This item"} is not eligible for exchange. ${eligibility.reason}`
          );
        }
      }
    }

    const { PaymentRepository } = await import("../payment/payment.repository");
    const onlinePayment = await PaymentRepository.findByOrderId(data.orderId);
    const totalOrderAmount = Number(order.pricing?.total ?? (order.pricing as any)?.finalTotal ?? 0);
    // On Partial COD orders, cap original_source refunds strictly to the online advance paid
    const maxOnlinePaid =
      onlinePayment && (onlinePayment.status === "captured" || onlinePayment.status === "partially_refunded")
        ? Number(onlinePayment.amount || 0)
        : String(order.paymentMethod || "").toLowerCase() === "cod" && Number(order.pricing?.codPartialPaymentAmount || 0) > 0
        ? Number(order.pricing?.codPartialPaymentAmount || 0)
        : 0;
    const expectedRefund =
      data.refundMethod === "original_source" && maxOnlinePaid > 0
        ? Math.min(totalOrderAmount, maxOnlinePaid)
        : totalOrderAmount;

    const returnDoc = await ReturnRepository.create({
      orderId: data.orderId,
      userId: String(order.userId),
      status: "requested",
      items: data.items,
      refundMethod: data.refundMethod,
      refundAmount: expectedRefund,
      upiId: data.upiId,
      bankDetails: data.bankDetails
    });

    logger.info(`[RETURN RAISED] Customer requested return for Order ${data.orderId}`);
    return returnDoc;
  }

  /**
   * Called by the Warehouse staff using a Barcode Scanner
   * This is "Step 2" of the Two-Step inwarding process. Starts the SLA timer.
   */
  static async inwardScanQC(returnId: string): Promise<IReturn> {
    const returnDoc = await ReturnRepository.findById(returnId);
    if (!returnDoc) throw new AppError("Return request not found", 404);

    if (returnDoc.status === "inwarded_for_qc") {
      throw new AppError("Package has already been inwarded for QC", 400);
    }
    
    // Even if it didn't have "reached_facility" (webhook failed), an inward scan overrides everything
    returnDoc.status = "inwarded_for_qc";
    returnDoc.inwardedAt = new Date();
    await returnDoc.save();

    logger.info(`[RETURN QC] Package for return ${returnId} inwarded. 48-hour SLA timer started.`);
    return returnDoc;
  }

  /**
   * Called by Admin when performing physical QC of the product
   */
  static async processQCResult(
    returnId: string, 
    action: "approve_full" | "approve_partial" | "reject" | "courier_dispute",
    qcNotes?: string,
    customRefundAmount?: number
  ): Promise<IReturn> {
    const returnDoc = await ReturnRepository.findById(returnId);
    if (!returnDoc) throw new AppError("Return request not found", 404);

    if (returnDoc.status !== "inwarded_for_qc") {
      throw new AppError(`Cannot perform QC. Current status is ${returnDoc.status}`, 400);
    }

    returnDoc.qcCompletedAt = new Date();
    returnDoc.qcNotes = qcNotes;

    switch (action) {
      case "reject":
        // Customer Fraud / Swapped Item
        returnDoc.status = "qc_failed";
        logger.info(`[RETURN QC] Return ${returnId} rejected. No refund will be issued.`);
        break;

      case "courier_dispute":
        // Courier broke it. Refund customer, but mark dispute to claim from Courier
        returnDoc.status = "refunded";
        returnDoc.actualRefundedAmount = returnDoc.refundAmount;
        returnDoc.courierDispute = true;
        returnDoc.disputeStatus = "pending";
        await this.executeRefund(returnDoc);
        break;

      case "approve_partial":
        // Admin manually entered the final amount to refund
        returnDoc.status = "partially_refunded";
        returnDoc.actualRefundedAmount = customRefundAmount;
        await this.executeRefund(returnDoc);
        break;

      case "approve_full":
        // Perfect condition
        returnDoc.status = "refunded";
        returnDoc.actualRefundedAmount = returnDoc.refundAmount;
        await this.executeRefund(returnDoc);
        break;
    }

    await returnDoc.save();
    return returnDoc;
  }

  /**
   * Internal helper to trigger PayU Refunds or PayU Payouts based on original payment
   */
  private static async executeRefund(returnDoc: IReturn) {
    logger.info(`[REFUND INITIATED] Processing refund of ₹${returnDoc.actualRefundedAmount} for Return ${returnDoc.id}`);
    
    if (returnDoc.refundMethod === "original_source") {
      // Prepaid / Partial-COD online advance: trigger actual payment gateway refund API
      const { OrderService } = await import("../order/order.service");
      await OrderService.requestRefund(
        returnDoc.orderId,
        returnDoc.actualRefundedAmount || returnDoc.refundAmount,
        returnDoc.qcNotes || `Return QC Approved (#${returnDoc.id})`,
        {
          restoreStock: returnDoc.status === "refunded" && !returnDoc.courierDispute,
          targetOrderStatus: "refunded",
        }
      );
      logger.info(`[PREPAID REFUND] Source Refund API succeeded for Order ${returnDoc.orderId}`);
    } 
    else if (returnDoc.refundMethod === "upi" || returnDoc.refundMethod === "bank_transfer") {
      // This was a COD Order. Requires Payout API
      const payoutRes = await PayuPayoutProvider.triggerPayout({
        transferId: returnDoc.id as string,
        amount: returnDoc.actualRefundedAmount || returnDoc.refundAmount,
        customerName: "Customer", // Ideally fetched from User table
        mode: returnDoc.refundMethod === "upi" ? "UPI" : "IMPS",
        upiId: returnDoc.upiId,
        bankDetails: returnDoc.bankDetails,
        purpose: "REFUND"
      });

      if (!payoutRes.success) {
        throw new AppError(`Payout Gateway Failed: ${payoutRes.message}`, 500);
      }
    }
  }

  /**
   * Automatic SLA refunds are disabled by store policy — all refunds must be processed manually by Admin.
   */
  static async processAutoRefundsSLA() {
    logger.info("[SLA AUTO-REFUND DISABLED] Skipping automatic return refunds — all refunds require manual Admin action.");
    return;
  }
}
