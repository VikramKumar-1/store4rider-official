import mongoose, { Schema } from "mongoose";
import { ICart, ICartItem, ICartSummary } from "@store4riders/shared-types";

const cartItemSchema = new Schema<ICartItem>({
  id: { type: String },
  productId: { type: String, required: true },
  variantId: { type: String },
  quantity: { type: Number, required: true, min: 1 },
  product: { type: Schema.Types.Mixed },
});

const cartSummarySchema = new Schema<ICartSummary>({
  subtotal: { type: Number, required: true, default: 0 },
  tax: { type: Number, required: true, default: 0 },
  shipping: { type: Number, required: true, default: 0 },
  total: { type: Number, required: true, default: 0 },
});

const cartSchema = new Schema<ICart>(
  {
    userId: { type: String, required: true, unique: true },
    items: [cartItemSchema],
    summary: { type: cartSummarySchema, required: true, default: () => ({ subtotal: 0, tax: 0, shipping: 0, total: 0 }) },
    abandonedReminder1SentAt: { type: Date, required: false },
    abandonedReminder2SentAt: { type: Date, required: false },
  },
  { timestamps: true }
);

cartSchema.index({ updatedAt: 1 });

const cachedCartModel = mongoose.models.Cart as mongoose.Model<ICart> | undefined;
if ((cachedCartModel as any)?.schema && typeof (cachedCartModel as any).schema.path === "function") {
  const cachedSchema = (cachedCartModel as any).schema;
  if (!cachedSchema.path("abandonedReminder1SentAt")) {
    cachedSchema.add({ abandonedReminder1SentAt: { type: Date, required: false } });
  }
  if (!cachedSchema.path("abandonedReminder2SentAt")) {
    cachedSchema.add({ abandonedReminder2SentAt: { type: Date, required: false } });
  }
}

export const CartModel = cachedCartModel || mongoose.model<ICart>("Cart", cartSchema);
