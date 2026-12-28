import { Document, Model, Schema, Types, model } from "mongoose";

export const BANNER_LINKS = ["none", "restaurant", "product", "category", "cuisine", "url"] as const;
export type BannerLinkType = (typeof BANNER_LINKS)[number];

/**
 * A promotional slide on the home screen, managed by administrators.
 *
 * It can point somewhere (a restaurant, a dish, a category, a cuisine, or a
 * web page), be limited to some delivery zones, and run between two dates.
 * `everywhere` mirrors "no zones" so the public read is one indexed filter.
 */
export interface IBanner extends Document {
    title: string;
    titleAr?: string | null;
    subtitle?: string | null;
    subtitleAr?: string | null;
    image: { url: string; id: string };
    link: { type: BannerLinkType; target?: string };
    zoneIds: Types.ObjectId[];
    everywhere: boolean;
    startsAt: Date;
    endsAt?: Date;
    isActive: boolean;
    sortOrder: number;
    createdBy?: Types.ObjectId;
    createdAt: Date;
    updatedAt: Date;
}

const bannerSchema = new Schema<IBanner>(
    {
        title: { type: String, required: true, trim: true, maxlength: 80 },
        titleAr: { type: String, trim: true, maxlength: 80, default: null },
        subtitle: { type: String, trim: true, maxlength: 160, default: null },
        subtitleAr: { type: String, trim: true, maxlength: 160, default: null },
        image: {
            url: { type: String, required: true },
            id: { type: String, required: true },
        },
        link: {
            type: new Schema({ type: { type: String, enum: BANNER_LINKS, required: true }, target: { type: String, maxlength: 500 } }, { _id: false }),
            required: true,
            default: () => ({ type: "none" }),
        },
        zoneIds: { type: [Schema.Types.ObjectId], ref: "DeliveryZone", default: [] },
        everywhere: { type: Boolean, required: true, default: true },
        startsAt: { type: Date, required: true, default: () => new Date() },
        endsAt: { type: Date },
        isActive: { type: Boolean, required: true, default: true },
        sortOrder: { type: Number, required: true, default: 0, min: -1000, max: 1000 },
        createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    },
    { timestamps: true }
);

// The home screen's read: live banners, in order.
bannerSchema.index({ isActive: 1, startsAt: 1, sortOrder: 1 });

export const Banner: Model<IBanner> = model<IBanner>("Banner", bannerSchema);
