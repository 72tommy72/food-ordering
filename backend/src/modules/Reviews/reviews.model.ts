import { Document, Model, Schema, Types, model } from "mongoose";

export interface IReview extends Document {
    productId: Types.ObjectId;
    userId: Types.ObjectId;
    rating: number;
    comment?: string;
    /** Hidden by an administrator: out of the public list and out of every rating. */
    isHidden: boolean;
    hiddenAt?: Date;
    createdAt: Date;
    updatedAt: Date;
}

const reviewSchema = new Schema<IReview>(
    {
        productId: { type: Schema.Types.ObjectId, ref: "Product", required: true, index: true },
        userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
        rating: { type: Number, min: 1, max: 5, required: true },
        comment: { type: String, trim: true, maxlength: 500 },
        isHidden: { type: Boolean, required: true, default: false },
        hiddenAt: { type: Date },
    },
    { timestamps: true }
);

// One review per user per product - without this a single account could inflate
// a product's rating indefinitely.
reviewSchema.index({ productId: 1, userId: 1 }, { unique: true });

export const Review: Model<IReview> = model<IReview>("Review", reviewSchema);
