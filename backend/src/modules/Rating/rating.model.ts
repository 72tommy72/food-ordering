import { Document, Model, Schema, Types, model } from "mongoose";
import type { UserRole } from "../Auth/auth.model";

/**
 * A rating one side of an order gives another.
 *
 * Every order has up to six of them - the customer rates the restaurant and
 * the driver, the restaurant rates the customer and the driver, the driver
 * rates the customer and the restaurant - and each side rates each of the
 * others ONCE per order. That is the unique index below, not a check in a
 * service that two requests could both pass.
 *
 * `targetId` is who is being rated: the restaurant's id, the driver's user id,
 * or the customer's user id. Aggregates are folded from these rows, so a rating
 * can be recomputed rather than trusted as a running total.
 */
export const RATING_TARGETS = ["restaurant", "driver", "customer"] as const;
export type RatingTarget = (typeof RATING_TARGETS)[number];

export interface IRating extends Document {
    orderId: Types.ObjectId;
    restaurantId: Types.ObjectId;
    branchId: Types.ObjectId;
    byId: Types.ObjectId;
    byRole: UserRole;
    target: RatingTarget;
    targetId: Types.ObjectId;
    score: number;
    comment?: string;
    at: Date;
}

const ratingSchema = new Schema<IRating>(
    {
        orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true },
        restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", required: true },
        branchId: { type: Schema.Types.ObjectId, ref: "Branch", required: true },
        byId: { type: Schema.Types.ObjectId, ref: "User", required: true },
        byRole: { type: String, enum: ["customer", "vendor", "driver", "admin"], required: true },
        target: { type: String, enum: RATING_TARGETS, required: true },
        targetId: { type: Schema.Types.ObjectId, required: true },
        score: { type: Number, required: true, min: 1, max: 5 },
        comment: { type: String, trim: true, maxlength: 500 },
        at: { type: Date, required: true },
    },
    { timestamps: true }
);

// One rating per side per target per order.
ratingSchema.index({ orderId: 1, byId: 1, target: 1 }, { unique: true });
// Everything one target has been given, for the aggregates.
ratingSchema.index({ target: 1, targetId: 1 });
// An order's ratings, for the blind read.
ratingSchema.index({ orderId: 1 });

export const Rating: Model<IRating> = model<IRating>("Rating", ratingSchema);
