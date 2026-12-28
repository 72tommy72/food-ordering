import { Document, Model, Schema, model } from "mongoose";

/**
 * A delivery zone: an area of a city with its own delivery terms.
 *
 *  - fee: what the customer pays for delivery into this zone;
 *  - minimumOrder: the smallest basket (before delivery, after discount) the
 *    zone accepts;
 *  - etaMinutes: typical travel time into the zone, added to a branch's own
 *    preparation time to quote an arrival estimate.
 *
 * Branches opt in to the zones they serve (`Branch.servesZones`); a customer's
 * address names the zone it is in. Checkout joins the two.
 */
export interface IDeliveryZone extends Document {
    name: string;
    nameAr?: string | null;
    city: string;
    /** Arabic display name of the city, when the stored name is not Arabic (seeded content). */
    cityAr?: string;
    fee: number;
    minimumOrder: number;
    etaMinutes: number;
    isActive: boolean;
    /**
     * The area drawn on the map (3-200 corners). Optional: a zone without one
     * is matched by name only. With one, an address's pin must fall inside it,
     * and a pin alone is enough to find the zone.
     */
    boundary?: Array<{ lat: number; lng: number }>;
    createdAt: Date;
    updatedAt: Date;
}

const deliveryZoneSchema = new Schema<IDeliveryZone>(
    {
        name: { type: String, required: true, trim: true, maxlength: 60 },
        nameAr: { type: String, trim: true, maxlength: 60, default: null },
        city: { type: String, required: true, trim: true, maxlength: 60 },
        cityAr: { type: String, trim: true, maxlength: 60 },
        fee: { type: Number, required: true, min: 0 },
        minimumOrder: { type: Number, required: true, min: 0, default: 0 },
        etaMinutes: { type: Number, required: true, min: 1, max: 240, default: 30 },
        isActive: { type: Boolean, required: true, default: true },
        boundary: {
            type: [new Schema({ lat: { type: Number, required: true, min: -90, max: 90 }, lng: { type: Number, required: true, min: -180, max: 180 } }, { _id: false })],
            default: undefined,
        },
    },
    { timestamps: true }
);

// One zone per name within a city; also the order the zone picker lists them in.
deliveryZoneSchema.index({ city: 1, name: 1 }, { unique: true });

export const DeliveryZone: Model<IDeliveryZone> = model<IDeliveryZone>("DeliveryZone", deliveryZoneSchema);
