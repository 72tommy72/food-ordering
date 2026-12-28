import { Document, Model, Schema, Types, model } from "mongoose";

export interface IOption {
    _id: Types.ObjectId;
    name: string;
    nameAr?: string | null;
    priceDelta: number;
    available: boolean;
}

export interface IOptionGroup {
    _id: Types.ObjectId;
    name: string;
    nameAr?: string | null;
    minSelect: number;
    maxSelect: number;
    options: IOption[];
}

export interface IProduct extends Document {
    /** The branch whose menu this is. Every product belongs to exactly one. */
    branchId: Types.ObjectId;
    name: string;
    nameAr?: string | null;
    description: string;
    descriptionAr?: string | null;
    price: number;
    /** Was declared as `String` while the schema stored an object - they now agree. */
    image: { url: string; id: string };
    category?: Types.ObjectId;
    /** The heading it sits under on its restaurant's own menu. */
    sectionId?: Types.ObjectId | null;
    quantity: number;
    available: boolean;
    /** The restaurant marks it as a dish it recommends ("Chef Pick"). */
    chefPick?: boolean;
    optionGroups: IOptionGroup[];
    /** Maintained from visible reviews; never written by a client. */
    ratingAverage: number;
    ratingCount: number;
    createdBy?: Types.ObjectId;
    createdAt: Date;
    updatedAt: Date;
}

const optionSchema = new Schema<IOption>({
    name: { type: String, required: true, trim: true, maxlength: 60 },
    nameAr: { type: String, trim: true, maxlength: 60, default: null },
    priceDelta: { type: Number, required: true, min: 0, default: 0 },
    available: { type: Boolean, required: true, default: true },
});

const optionGroupSchema = new Schema<IOptionGroup>({
    name: { type: String, required: true, trim: true, maxlength: 60 },
    nameAr: { type: String, trim: true, maxlength: 60, default: null },
    minSelect: { type: Number, required: true, min: 0, max: 20, default: 0 },
    maxSelect: { type: Number, required: true, min: 1, max: 30, default: 1 },
    options: { type: [optionSchema], default: [] },
});

export const productSchema = new Schema<IProduct>(
    {
        branchId: { type: Schema.Types.ObjectId, ref: "Branch", required: true },
        name: { type: String, required: true, trim: true },
        nameAr: { type: String, trim: true, maxlength: 120, default: null },
        description: { type: String, required: true, trim: true },
        descriptionAr: { type: String, trim: true, maxlength: 2000, default: null },
        price: { type: Number, required: true, min: 0 },
        image: {
            url: { type: String, required: true },
            id: { type: String, required: true },
        },
        quantity: { type: Number, required: true, min: 0, default: 0 },
        available: { type: Boolean, required: true, default: true },
        /** A dish the restaurant recommends ("Chef Pick"). A product flag - not a per-option one. */
        chefPick: { type: Boolean, required: true, default: false },
        category: { type: Schema.Types.ObjectId, ref: "Category", index: true },
        sectionId: { type: Schema.Types.ObjectId, ref: "MenuSection", default: null, index: true },
        optionGroups: { type: [optionGroupSchema], default: [] },
        ratingAverage: { type: Number, required: true, min: 0, max: 5, default: 0 },
        ratingCount: { type: Number, required: true, min: 0, default: 0 },
        createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    },
    { timestamps: true }
);

/**
 * Added with the paginated list endpoint, not speculatively: GET /products sorts
 * by `createdAt` descending on every request unless the caller asks otherwise,
 * so without this the default page is an in-memory sort of the whole collection.
 *
 * The standalone `category` index above still serves the `?category=` filter.
 * If category-filtered listing becomes the hot path, the next step is to replace
 * it with a compound { category: 1, createdAt: -1 } - deliberately not done now,
 * because there is no traffic to justify it yet.
 */
productSchema.index({ createdAt: -1 });

// A branch's menu, read by category then name - the menu page and vendor lists.
productSchema.index({ branchId: 1, category: 1, name: 1 });

export const Product: Model<IProduct> = model<IProduct>("Product", productSchema);
