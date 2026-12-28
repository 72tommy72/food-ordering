import { Document, Model, Schema, Types, model } from "mongoose";
import { CUISINES, Cuisine, OpeningHoursEntry } from "./restaurant.types";

/**
 * A restaurant brand and its branches.
 *
 * Ownership is ONE relationship: `Restaurant.ownerId -> Branch.restaurantId`.
 * A vendor owns a restaurant; everything a vendor may see or change - branches,
 * menus, orders, reports - is reached through the branches of the restaurants
 * they own, and that scope is always resolved from these two collections, never
 * from an id the caller sent.
 */
export interface IRestaurant extends Document {
    name: string;
    nameAr?: string | null;
    slug: string;
    description?: string;
    descriptionAr?: string | null;
    highlights?: Array<{ icon?: string; title: string; titleAr?: string | null; text?: string; textAr?: string | null }>;
    logo?: { url: string; id: string };
    cover?: { url: string; id: string };
    cuisines: Cuisine[];
    ownerId?: Types.ObjectId;
    isActive: boolean;
    /** This restaurant's own commission rate; unset means the platform default. */
    commissionRate?: number | null;
    /** Folded from its products' visible reviews by Reviews; never written by a client. */
    ratingAverage: number;
    ratingCount: number;
    /** Folded from customers' order ratings (the service, not the dishes). */
    serviceRatingAverage?: number;
    serviceRatingCount?: number;
    /** How many 1..5-star service ratings it has (index 0 = one star). */
    serviceRatingStars?: number[];
    createdBy?: Types.ObjectId;
    createdAt: Date;
    updatedAt: Date;
}

const imageSchema = { url: { type: String }, id: { type: String } };

const restaurantSchema = new Schema<IRestaurant>(
    {
        name: { type: String, required: true, trim: true, maxlength: 80 },
        nameAr: { type: String, trim: true, maxlength: 80, default: null },
        slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
        description: { type: String, trim: true, maxlength: 1000 },
        descriptionAr: { type: String, trim: true, maxlength: 1000, default: null },
        highlights: [
            {
                _id: false,
                icon: { type: String, trim: true, maxlength: 40 },
                title: { type: String, required: true, trim: true, maxlength: 60 },
                titleAr: { type: String, trim: true, maxlength: 60, default: null },
                text: { type: String, trim: true, maxlength: 120 },
                textAr: { type: String, trim: true, maxlength: 120, default: null },
            },
        ],
        logo: imageSchema,
        cover: imageSchema,
        cuisines: { type: [String], enum: CUISINES, default: [] },
        ownerId: { type: Schema.Types.ObjectId, ref: "User", index: true },
        isActive: { type: Boolean, required: true, default: true },
        commissionRate: { type: Number, min: 0, max: 0.5, default: null },
        ratingAverage: { type: Number, required: true, min: 0, max: 5, default: 0 },
        ratingCount: { type: Number, required: true, min: 0, default: 0 },
        serviceRatingAverage: { type: Number, min: 0, max: 5, default: 0 },
        serviceRatingCount: { type: Number, min: 0, default: 0 },
        serviceRatingStars: { type: [Number], default: undefined },
        createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    },
    { timestamps: true }
);

// The public list: active restaurants, newest first.
restaurantSchema.index({ isActive: 1, createdAt: -1 });

export interface IBranch extends Document {
    restaurantId: Types.ObjectId;
    name: string;
    nameAr?: string | null;
    /** `location` puts the branch on a map (tracking, distance). Optional. */
    /** `line1Ar` / `areaAr` / `cityAr` are the Arabic names, kept for content that was seeded in English. */
    address: { line1: string; line1Ar?: string; area?: string; areaAr?: string; city: string; cityAr?: string; location?: { lat: number; lng: number } };
    phone: string;
    openingHours: OpeningHoursEntry[];
    isAcceptingOrders: boolean;
    /** Customers may order ahead and collect at the counter. */
    offersPickup: boolean;
    preparationMinutes: number;
    servesZones: Types.ObjectId[];
    createdAt: Date;
    updatedAt: Date;
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

const branchSchema = new Schema<IBranch>(
    {
        restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", required: true, index: true },
        name: { type: String, required: true, trim: true, maxlength: 80 },
        nameAr: { type: String, trim: true, maxlength: 80, default: null },
        address: {
            line1: { type: String, required: true, trim: true, maxlength: 200 },
            line1Ar: { type: String, trim: true, maxlength: 200 },
            area: { type: String, trim: true, maxlength: 80 },
            areaAr: { type: String, trim: true, maxlength: 80 },
            city: { type: String, required: true, trim: true, maxlength: 60 },
            cityAr: { type: String, trim: true, maxlength: 60 },
            location: { type: new Schema({ lat: { type: Number, required: true, min: -90, max: 90 }, lng: { type: Number, required: true, min: -180, max: 180 } }, { _id: false }), required: false },
        },
        phone: { type: String, required: true, trim: true, maxlength: 30 },
        openingHours: [
            {
                _id: false,
                day: { type: Number, required: true, min: 0, max: 6 },
                open: { type: String, required: true, match: HHMM },
                close: { type: String, required: true, match: HHMM },
            },
        ],
        isAcceptingOrders: { type: Boolean, required: true, default: true },
        offersPickup: { type: Boolean, required: true, default: true },
        preparationMinutes: { type: Number, required: true, min: 5, max: 180, default: 20 },
        servesZones: [{ type: Schema.Types.ObjectId, ref: "DeliveryZone" }],
    },
    { timestamps: true }
);

branchSchema.index({ servesZones: 1 });

export const Restaurant: Model<IRestaurant> = model<IRestaurant>("Restaurant", restaurantSchema);
export const Branch: Model<IBranch> = model<IBranch>("Branch", branchSchema);
