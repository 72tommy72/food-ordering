import { Document, Model, Schema, Types, model } from "mongoose";
import { CUISINES, Cuisine } from "../Restaurant/restaurant.types";

/**
 * A restaurant asking to join the platform, sent from the public "partner
 * with us" form. An administrator approves it - which creates the restaurant,
 * unlisted, and emails its owner an invitation - or declines it with a reason
 * the applicant is emailed.
 */

export const JOIN_REQUEST_STATUSES = ["pending", "approved", "rejected"] as const;
export type JoinRequestStatus = (typeof JOIN_REQUEST_STATUSES)[number];

export interface IJoinRequest extends Document {
    restaurantName: string;
    restaurantNameAr?: string | null;
    cuisines: Cuisine[];
    city: string;
    branchCount: number;
    contactName: string;
    /** Lower-cased: the owner invitation goes here. */
    email: string;
    phone: string;
    message?: string;
    language: "en" | "ar";
    status: JoinRequestStatus;
    decidedBy?: Types.ObjectId;
    decidedAt?: Date;
    rejectionReason?: string;
    /** The restaurant an approval created. */
    restaurantId?: Types.ObjectId;
    createdAt: Date;
    updatedAt: Date;
}

const joinRequestSchema = new Schema<IJoinRequest>(
    {
        restaurantName: { type: String, required: true, trim: true, maxlength: 100 },
        restaurantNameAr: { type: String, default: null, trim: true, maxlength: 100 },
        cuisines: { type: [{ type: String, enum: CUISINES }], default: [] },
        city: { type: String, required: true, trim: true, maxlength: 60 },
        branchCount: { type: Number, default: 1, min: 1, max: 500 },
        contactName: { type: String, required: true, trim: true, maxlength: 80 },
        email: { type: String, required: true, lowercase: true, trim: true },
        phone: { type: String, required: true, trim: true, maxlength: 30 },
        message: { type: String, trim: true, maxlength: 1000 },
        language: { type: String, enum: ["en", "ar"], default: "en" },
        status: { type: String, enum: JOIN_REQUEST_STATUSES, default: "pending" },
        decidedBy: { type: Schema.Types.ObjectId, ref: "User" },
        decidedAt: { type: Date },
        rejectionReason: { type: String, trim: true, maxlength: 500 },
        restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant" },
    },
    { timestamps: true }
);
joinRequestSchema.index({ status: 1, createdAt: -1 });
joinRequestSchema.index({ email: 1, status: 1 });

export const JoinRequest: Model<IJoinRequest> = model<IJoinRequest>("JoinRequest", joinRequestSchema);
