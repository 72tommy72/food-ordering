import { Document, Model, Schema, Types, model } from "mongoose";
import { ADDRESS_LABELS, AddressLabel } from "./address.types";

export interface IAddress extends Document {
    userId: Types.ObjectId;
    label: AddressLabel;
    title?: string;
    line1: string;
    building?: string;
    floor?: string;
    apartment?: string;
    area?: string;
    /** Arabic display name of the area, when the stored name is not Arabic (seeded content). */
    areaAr?: string;
    city: string;
    /** Arabic display name of the city, when the stored name is not Arabic (seeded content). */
    cityAr?: string;
    zoneId: Types.ObjectId;
    phone?: string;
    notes?: string;
    location?: { lat: number; lng: number };
    isDefault: boolean;
    createdAt: Date;
    updatedAt: Date;
}

const addressSchema = new Schema<IAddress>(
    {
        userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
        label: { type: String, enum: ADDRESS_LABELS, required: true, default: "home" },
        title: { type: String, trim: true, maxlength: 40 },
        line1: { type: String, required: true, trim: true, maxlength: 200 },
        building: { type: String, trim: true, maxlength: 40 },
        floor: { type: String, trim: true, maxlength: 20 },
        apartment: { type: String, trim: true, maxlength: 20 },
        area: { type: String, trim: true, maxlength: 80 },
        areaAr: { type: String, trim: true, maxlength: 80 },
        city: { type: String, required: true, trim: true, maxlength: 60 },
        cityAr: { type: String, trim: true, maxlength: 60 },
        zoneId: { type: Schema.Types.ObjectId, ref: "DeliveryZone", required: true },
        phone: { type: String, trim: true, maxlength: 30 },
        notes: { type: String, trim: true, maxlength: 300 },
        location: {
            type: new Schema({ lat: { type: Number, min: -90, max: 90 }, lng: { type: Number, min: -180, max: 180 } }, { _id: false }),
            required: false,
        },
        isDefault: { type: Boolean, required: true, default: false },
    },
    { timestamps: true }
);

// The address book is always read per user, default first then newest.
addressSchema.index({ userId: 1, isDefault: -1, createdAt: -1 });

export const Address: Model<IAddress> = model<IAddress>("Address", addressSchema);
