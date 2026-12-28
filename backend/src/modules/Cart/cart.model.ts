import { Document, Model, Schema, Types, model } from "mongoose";

/**
 * A customer's basket. Usually one branch; with `addToGroup` up to three, each
 * line carrying the branch it is from - checkout then places one order per
 * branch (one kitchen, one driver each), paid together. `branchId` is the
 * first branch; a line without its own `branchId` (written before baskets
 * could hold several) belongs to it.
 *
 * Lines store identities and choices only - product id, option ids, quantity,
 * a note - plus the product's name at the time, so a line whose product was
 * later deleted can still say what it was. Prices are NEVER stored here: they
 * are read live on every view and frozen only when an order is placed.
 */

export interface ICartSelection {
    groupId: Types.ObjectId;
    optionIds: Types.ObjectId[];
}

export interface ICartLine {
    lineId: Types.ObjectId;
    productId: Types.ObjectId;
    /** The branch the product is from. */
    branchId?: Types.ObjectId;
    name: string;
    quantity: number;
    selections: ICartSelection[];
    note?: string;
}

export interface ICartCoupon {
    couponId?: Types.ObjectId;
    code: string;
    discountType: "percentage" | "fixed";
    discountValue: number;
}

export interface ICart extends Document {
    userId: Types.ObjectId;
    branchId?: Types.ObjectId;
    items: ICartLine[];
    coupon?: ICartCoupon;
    /**
     * Bumped on every change to the basket. A card checkout records it, and
     * settlement empties the cart only if it has not moved since - so paying
     * for yesterday's basket never wipes the one the customer is building now.
     */
    revision: number;
    /** Set while a checkout is running; a second checkout meanwhile is refused. */
    checkoutLockedUntil?: Date;
    checkoutLockToken?: string;
    createdAt: Date;
    updatedAt: Date;
}

const selectionSchema = new Schema<ICartSelection>(
    {
        groupId: { type: Schema.Types.ObjectId, required: true },
        optionIds: { type: [Schema.Types.ObjectId], default: [] },
    },
    { _id: false }
);

const lineSchema = new Schema<ICartLine>(
    {
        lineId: { type: Schema.Types.ObjectId, required: true },
        productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
        branchId: { type: Schema.Types.ObjectId, ref: "Branch" },
        name: { type: String, required: true },
        quantity: { type: Number, required: true, min: 1, max: 99 },
        selections: { type: [selectionSchema], default: [] },
        note: { type: String, trim: true, maxlength: 200 },
    },
    { _id: false }
);

const cartSchema = new Schema<ICart>(
    {
        userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
        branchId: { type: Schema.Types.ObjectId, ref: "Branch" },
        items: { type: [lineSchema], default: [] },
        coupon: {
            type: new Schema<ICartCoupon>(
                {
                    couponId: { type: Schema.Types.ObjectId, ref: "Coupon" },
                    code: { type: String, required: true },
                    discountType: { type: String, enum: ["percentage", "fixed"], required: true },
                    discountValue: { type: Number, required: true },
                },
                { _id: false }
            ),
            required: false,
        },
        revision: { type: Number, required: true, default: 0 },
        checkoutLockedUntil: { type: Date },
        checkoutLockToken: { type: String },
    },
    // Two tabs editing one basket: the second save fails with a VersionError
    // (409 CONCURRENT_MODIFICATION) instead of silently undoing the first.
    { timestamps: true, optimisticConcurrency: true }
);

export const Cart: Model<ICart> = model<ICart>("Cart", cartSchema);
