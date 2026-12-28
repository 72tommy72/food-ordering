import { Document, Model, Schema, model } from "mongoose";

export interface ICoupon extends Document {
    code: string;
    discountType: "percentage" | "fixed";
    discountValue: number;
    minAmount: number;
    expiresAt?: Date;
    isActive: boolean;
    /** null = unlimited redemptions overall. */
    maxUses: number | null;
    usedCount: number;
    /** How many times one account may redeem this coupon. */
    maxUsesPerUser: number;
    /** userId -> redemptions by that user. Keyed by id so the per-user cap can be
     *  enforced inside a single atomic update filter (see coupon.service). */
    usage: Map<string, number>;
    /** Set: the coupon is valid only on this restaurant's orders. Unset: platform-wide. */
    restaurantId?: import("mongoose").Types.ObjectId;
    createdAt: Date;
    updatedAt: Date;
}

const couponSchema = new Schema<ICoupon>(
    {
        code: { type: String, required: true, unique: true, uppercase: true, trim: true },
        discountType: { type: String, enum: ["percentage", "fixed"], required: true },
        discountValue: {
            type: Number,
            required: true,
            min: 0,
            // Path-level so it also runs under validateSync() and on update
            // validators, which schema-level pre('validate') middleware does not.
            validate: {
                validator(this: ICoupon, value: number) {
                    return this.discountType !== "percentage" || value <= 100;
                },
                message: "A percentage discount cannot exceed 100",
            },
        },
        minAmount: { type: Number, default: 0, min: 0 },
        expiresAt: { type: Date },
        isActive: { type: Boolean, default: true },

        // SEC-03: the schema previously had no notion of usage at all, so any
        // coupon could be redeemed by anyone, an unlimited number of times.
        maxUses: { type: Number, default: null, min: 1 },
        usedCount: { type: Number, default: 0, min: 0 },
        maxUsesPerUser: { type: Number, default: 1, min: 1 },
        usage: { type: Map, of: Number, default: () => new Map<string, number>() },
        restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant" },
    },
    { timestamps: true }
);

export const Coupon: Model<ICoupon> = model<ICoupon>("Coupon", couponSchema);
