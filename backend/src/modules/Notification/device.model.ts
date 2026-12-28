import { Document, Model, Schema, Types, model } from "mongoose";

export const DEVICE_PLATFORMS = ["android", "ios", "web"] as const;
export type DevicePlatform = (typeof DEVICE_PLATFORMS)[number];

/**
 * A phone or browser that receives push notifications for one account. The
 * token is issued by Firebase Cloud Messaging on the device; it belongs to the
 * account that registered it last (a shared or resold phone moves with the
 * person signed in), and is dropped when FCM reports it gone.
 */
export interface IDeviceToken extends Document {
    userId: Types.ObjectId;
    token: string;
    platform: DevicePlatform;
    /** The sign-in it was registered from (a digest, as sessions are stored): signing that session out removes the device. */
    sessionDigest?: string;
    lastSeenAt: Date;
    createdAt: Date;
}

const deviceSchema = new Schema<IDeviceToken>(
    {
        userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
        token: { type: String, required: true, unique: true, maxlength: 4096 },
        platform: { type: String, enum: DEVICE_PLATFORMS, required: true },
        sessionDigest: { type: String },
        lastSeenAt: { type: Date, required: true, default: () => new Date() },
    },
    { timestamps: { createdAt: true, updatedAt: false } }
);

deviceSchema.index({ userId: 1, lastSeenAt: -1 });

export const DeviceToken: Model<IDeviceToken> = model<IDeviceToken>("DeviceToken", deviceSchema);
