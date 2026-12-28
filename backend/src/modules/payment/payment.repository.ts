import { IPayment, PaymentStatus, IRefund } from "@store4riders/shared-types";
import { PaymentModel, PaymentDocument } from "./payment.model";
import { ClientSession } from "mongoose";

export class PaymentRepository {
  static async create(data: Partial<IPayment>, session?: ClientSession): Promise<PaymentDocument> {
    const payment = new PaymentModel(data);
    return payment.save({ session });
  }

  static async findById(id: string, session?: ClientSession): Promise<PaymentDocument | null> {
    return PaymentModel.findById(id).session(session || null).exec();
  }

  static async findByGatewayOrderId(gatewayOrderId: string, session?: ClientSession): Promise<PaymentDocument | null> {
    return PaymentModel.findOne({ gatewayOrderId }).session(session || null).exec();
  }

  static async findByGatewayPaymentId(gatewayPaymentId: string, session?: ClientSession): Promise<PaymentDocument | null> {
    return PaymentModel.findOne({
      gatewayPaymentId,
      status: { $in: ["captured", "refunded", "partially_refunded"] },
    })
      .session(session || null)
      .exec();
  }

  static async findByOrderId(orderId: string, session?: ClientSession): Promise<PaymentDocument | null> {
    return PaymentModel.findOne({
      orderId,
      paymentPurpose: { $ne: "exchange_fee" },
    })
      .sort({ createdAt: -1 })
      .session(session || null)
      .exec();
  }

  static async findByOrderIdAndPurpose(
    orderId: string,
    purpose: "order" | "exchange_fee",
    session?: ClientSession
  ): Promise<PaymentDocument | null> {
    const query =
      purpose === "order"
        ? { orderId, paymentPurpose: { $ne: "exchange_fee" } }
        : { orderId, paymentPurpose: "exchange_fee" };
    return PaymentModel.findOne(query)
      .sort({ createdAt: -1 })
      .session(session || null)
      .exec();
  }

  static async findByIdempotencyKey(idempotencyKey: string, session?: ClientSession): Promise<PaymentDocument | null> {
    return PaymentModel.findOne({ idempotencyKey }).session(session || null).exec();
  }

  static async atomicStatusTransition(
    id: string,
    fromStatus: PaymentStatus | PaymentStatus[],
    toStatus: PaymentStatus,
    updates: Partial<IPayment> = {},
    session?: ClientSession
  ): Promise<PaymentDocument | null> {
    const statuses = Array.isArray(fromStatus) ? fromStatus : [fromStatus];
    
    return PaymentModel.findOneAndUpdate(
      { _id: id, status: { $in: statuses } },
      { $set: { status: toStatus, ...updates } },
      { new: true, session }
    ).exec();
  }

  static async addWebhookEvent(id: string, eventId: string, session?: ClientSession): Promise<PaymentDocument | null> {
    return PaymentModel.findByIdAndUpdate(
      id,
      { $addToSet: { webhookEvents: eventId } },
      { new: true, session }
    ).exec();
  }

  /**
   * Atomically claims a webhook event ID in a single DB operation to prevent concurrent check-then-insert races.
   * Returns true if this call newly claimed the event ID, false if it had already been claimed.
   */
  static async claimWebhookEvent(id: string, eventId: string, session?: ClientSession): Promise<boolean> {
    const claimed = await PaymentModel.findOneAndUpdate(
      { _id: id, webhookEvents: { $ne: eventId } },
      { $addToSet: { webhookEvents: eventId } },
      { new: true, session }
    ).exec();
    return !!claimed;
  }

  static async hasProcessedEvent(id: string, eventId: string): Promise<boolean> {
    const payment = await PaymentModel.findOne({ _id: id, webhookEvents: eventId }).lean().exec();
    return !!payment;
  }

  static async addRefund(id: string, refund: IRefund, session?: ClientSession): Promise<PaymentDocument | null> {
    return PaymentModel.findByIdAndUpdate(
      id,
      { $push: { refunds: refund } },
      { new: true, session }
    ).exec();
  }

  /**
   * Atomically claims an exclusive in-flight refund lock on a captured/partially_refunded Payment document
   * so concurrent Admin refunds, customer self-cancels, or double-clicks can never issue a second gateway refund.
   */
  static async acquireRefundLock(id: string, lockToken: string, ttlMs = 60000): Promise<boolean> {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlMs);
    const locked = await PaymentModel.findOneAndUpdate(
      {
        _id: id,
        status: { $in: ["captured", "partially_refunded"] },
        $or: [
          { refundLockToken: { $exists: false } },
          { refundLockToken: null },
          { refundLockExpiresAt: { $lte: now } },
        ],
      },
      { $set: { refundLockToken: lockToken, refundLockExpiresAt: expiresAt } },
      { new: true }
    ).exec();
    return Boolean(locked);
  }

  static async releaseRefundLock(id: string, lockToken: string): Promise<void> {
    await PaymentModel.updateOne(
      { _id: id, refundLockToken: lockToken },
      { $unset: { refundLockToken: 1, refundLockExpiresAt: 1 } }
    ).exec();
  }

  /**
   * Finds recent unresolved exchange-fee online payments for fast background S2S reconciliation.
   */
  static async findRecentPendingExchangeFeePayments(
    sinceDate: Date,
    untilDate: Date,
    limit = 25
  ): Promise<IPayment[]> {
    return PaymentModel.find({
      paymentPurpose: "exchange_fee",
      status: { $in: ["created", "pending"] },
      gatewayOrderId: { $exists: true, $nin: ["", null] },
      createdAt: { $gte: sinceDate, $lte: untilDate },
    })
      .sort({ createdAt: 1 })
      .limit(limit)
      .lean()
      .exec() as unknown as IPayment[];
  }

  /**
   * Returns a paginated, searchable ledger of all recorded refunds by unwinding
   * existing `Payment.refunds[]` documents (zero extra storage / zero new collection).
   */
  static async findRefundsPaginated(params: {
    page: number;
    limit: number;
    search?: string;
    gateway?: string;
    status?: string;
  }): Promise<{
    items: Array<{
      paymentId: string;
      orderId: string;
      orderNumber: string;
      orderStatus: string;
      customerName: string;
      customerEmail: string;
      customerPhone: string;
      gateway: string;
      paymentMethod: string;
      paymentStatus: string;
      paymentAmount: number;
      gatewayOrderId: string;
      gatewayPaymentId: string;
      refundId: string;
      amount: number;
      reason: string;
      status: string;
      createdAt: Date | string;
    }>;
    totalCount: number;
  }> {
    const page = Math.max(1, Math.floor(params.page || 1));
    const limit = Math.min(100, Math.max(1, Math.floor(params.limit || 20)));
    const skip = (page - 1) * limit;

    const preMatch: Record<string, any> = {
      "refunds.0": { $exists: true },
    };
    if (params.gateway && params.gateway !== "all") {
      preMatch.gateway = String(params.gateway).trim().toLowerCase();
    }

    const postMatch: Record<string, any> = {};
    if (params.status && params.status !== "all") {
      postMatch["refunds.status"] = new RegExp(
        `^${String(params.status).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
        "i"
      );
    }

    if (params.search && params.search.trim()) {
      const escaped = params.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const rx = new RegExp(escaped, "i");
      postMatch.$or = [
        { "refunds.refundId": rx },
        { "refunds.reason": rx },
        { gatewayOrderId: rx },
        { gatewayPaymentId: rx },
        { "orderDoc.orderNumber": rx },
        { "orderDoc.shippingAddress.fullName": rx },
        { "orderDoc.customerEmail": rx },
        { "orderDoc.guestEmail": rx },
      ];
    }

    const pipeline: any[] = [
      { $match: preMatch },
      { $unwind: "$refunds" },
      {
        $addFields: {
          orderObjId: {
            $convert: {
              input: "$orderId",
              to: "objectId",
              onError: null,
              onNull: null,
            },
          },
        },
      },
      {
        $lookup: {
          from: "orders",
          localField: "orderObjId",
          foreignField: "_id",
          as: "orderDoc",
        },
      },
      {
        $unwind: {
          path: "$orderDoc",
          preserveNullAndEmptyArrays: true,
        },
      },
      ...(Object.keys(postMatch).length > 0 ? [{ $match: postMatch }] : []),
      {
        $sort: {
          "refunds.createdAt": -1,
          updatedAt: -1,
          _id: -1,
        },
      },
      {
        $facet: {
          items: [
            { $skip: skip },
            { $limit: limit },
            {
              $project: {
                _id: 0,
                paymentId: { $toString: "$_id" },
                orderId: { $ifNull: ["$orderId", ""] },
                orderNumber: { $ifNull: ["$orderDoc.orderNumber", "$orderId"] },
                orderStatus: { $ifNull: ["$orderDoc.status", ""] },
                customerName: { $ifNull: ["$orderDoc.shippingAddress.fullName", "Customer"] },
                customerEmail: {
                  $ifNull: ["$orderDoc.customerEmail", { $ifNull: ["$orderDoc.guestEmail", ""] }],
                },
                customerPhone: { $ifNull: ["$orderDoc.shippingAddress.phone", ""] },
                gateway: { $ifNull: ["$gateway", ""] },
                paymentMethod: { $ifNull: ["$method", ""] },
                paymentStatus: { $ifNull: ["$status", ""] },
                paymentAmount: { $ifNull: ["$amount", 0] },
                gatewayOrderId: { $ifNull: ["$gatewayOrderId", ""] },
                gatewayPaymentId: { $ifNull: ["$gatewayPaymentId", ""] },
                refundId: { $ifNull: ["$refunds.refundId", ""] },
                amount: { $ifNull: ["$refunds.amount", 0] },
                reason: { $ifNull: ["$refunds.reason", ""] },
                status: { $ifNull: ["$refunds.status", "processed"] },
                createdAt: { $ifNull: ["$refunds.createdAt", "$updatedAt"] },
              },
            },
          ],
          totalCount: [{ $count: "count" }],
        },
      },
    ];

    const [result] = await PaymentModel.aggregate(pipeline).exec();
    return {
      items: Array.isArray(result?.items) ? result.items : [],
      totalCount: Number(result?.totalCount?.[0]?.count || 0),
    };
  }
}
