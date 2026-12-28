import { Document, Model, Schema, Types, model } from "mongoose";

/**
 * A heading on a restaurant's own menu - "Offers", "Burgers", "Sides",
 * "Drinks" - in the order the restaurant wants. Shared by all of the
 * restaurant's branches. The platform-wide categories stay for search and
 * filtering; sections are how one restaurant lays out its menu.
 */
export interface IMenuSection extends Document {
    restaurantId: Types.ObjectId;
    name: string;
    nameAr?: string | null;
    /** Smaller first. */
    sortOrder: number;
    /** A hidden section keeps its products off the section layout (they appear under "More"). */
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
}

const sectionSchema = new Schema<IMenuSection>(
    {
        restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", required: true },
        name: { type: String, required: true, trim: true, maxlength: 60 },
        nameAr: { type: String, trim: true, maxlength: 60, default: null },
        sortOrder: { type: Number, required: true, default: 0 },
        isActive: { type: Boolean, required: true, default: true },
    },
    { timestamps: true }
);

sectionSchema.index({ restaurantId: 1, name: 1 }, { unique: true });
sectionSchema.index({ restaurantId: 1, sortOrder: 1 });

export const MenuSection: Model<IMenuSection> = model<IMenuSection>("MenuSection", sectionSchema);
