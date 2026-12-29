import mongoose from "mongoose";
import { CartModel } from "./cart.model";
import { ICart } from "@store4riders/shared-types";

export class CartRepository {
  static async findById(cartId: string): Promise<ICart | null> {
    if (!cartId || !mongoose.Types.ObjectId.isValid(cartId)) return null;
    return CartModel.findById(cartId).lean().exec() as unknown as ICart | null;
  }

  static async findByUserId(userId: string): Promise<ICart | null> {
    return CartModel.findOne({ userId }).lean().exec() as unknown as ICart | null;
  }

  static async upsert(userId: string, data: Partial<ICart>): Promise<ICart> {
    const {
      _id,
      createdAt,
      updatedAt,
      __v,
      abandonedReminder1SentAt: _r1,
      abandonedReminder2SentAt: _r2,
      ...cleanData
    } = data as any;
    return CartModel.findOneAndUpdate(
      { userId },
      {
        $set: cleanData,
        $unset: { abandonedReminder1SentAt: 1, abandonedReminder2SentAt: 1 },
      },
      { new: true, upsert: true }
    ).lean().exec() as unknown as ICart;
  }

  static async clear(userId: string, session?: any): Promise<void> {
    await CartModel.findOneAndDelete({ userId }, { session }).exec();
  }

  static async findAbandonedCartsForReminder1(
    minAgeDate: Date,
    maxAgeDate: Date,
    limit = 30
  ): Promise<any[]> {
    return CartModel.find({
      "items.0": { $exists: true },
      updatedAt: { $lte: minAgeDate, $gte: maxAgeDate },
      $or: [
        { abandonedReminder1SentAt: { $exists: false } },
        { abandonedReminder1SentAt: null },
      ],
    })
      .sort({ updatedAt: 1 })
      .limit(limit)
      .lean()
      .exec();
  }

  static async findAbandonedCartsForReminder2(
    minAgeDate: Date,
    maxAgeDate: Date,
    limit = 30
  ): Promise<any[]> {
    return CartModel.find({
      "items.0": { $exists: true },
      updatedAt: { $lte: minAgeDate, $gte: maxAgeDate },
      abandonedReminder1SentAt: { $exists: true, $ne: null },
      $or: [
        { abandonedReminder2SentAt: { $exists: false } },
        { abandonedReminder2SentAt: null },
      ],
    })
      .sort({ updatedAt: 1 })
      .limit(limit)
      .lean()
      .exec();
  }

  static async claimAbandonedReminder(
    cartId: string,
    expectedUpdatedAt: Date | string,
    field: "abandonedReminder1SentAt" | "abandonedReminder2SentAt"
  ): Promise<any | null> {
    return CartModel.findOneAndUpdate(
      {
        _id: cartId,
        updatedAt: expectedUpdatedAt,
        $or: [{ [field]: { $exists: false } }, { [field]: null }],
      },
      { $set: { [field]: new Date() } },
      { new: true, timestamps: false }
    )
      .lean()
      .exec();
  }

  static async releaseAbandonedReminder(
    cartId: string,
    field: "abandonedReminder1SentAt" | "abandonedReminder2SentAt"
  ): Promise<void> {
    await CartModel.updateOne(
      { _id: cartId },
      { $unset: { [field]: 1 } },
      { timestamps: false }
    ).exec();
  }
}
