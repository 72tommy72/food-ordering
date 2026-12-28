import { Document, Model, Schema, Types, model } from "mongoose";

export const FAVORITE_KINDS = ["restaurant", "product"] as const;
export type FavoriteKind = (typeof FAVORITE_KINDS)[number];

/** One heart: a customer, a kind, and the restaurant or product it points at. */
export interface IFavorite extends Document {
    userId: Types.ObjectId;
    kind: FavoriteKind;
    targetId: Types.ObjectId;
    createdAt: Date;
}

const favoriteSchema = new Schema<IFavorite>(
    {
        userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
        kind: { type: String, enum: FAVORITE_KINDS, required: true },
        targetId: { type: Schema.Types.ObjectId, required: true },
    },
    { timestamps: { createdAt: true, updatedAt: false } }
);

// A heart is a set membership: adding twice is still one heart.
favoriteSchema.index({ userId: 1, kind: 1, targetId: 1 }, { unique: true });

export const Favorite: Model<IFavorite> = model<IFavorite>("Favorite", favoriteSchema);
