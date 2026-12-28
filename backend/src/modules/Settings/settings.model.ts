import { Document, Model, Schema, model } from "mongoose";

/**
 * The currencies the platform can charge in. A closed list because every
 * amount in the system - prices, fees, totals, Stripe charges - is in the one
 * platform currency, and each of these is one Stripe supports with two minor
 * units.
 */
export const SUPPORTED_CURRENCIES = ["EGP", "USD", "EUR", "GBP", "SAR", "AED"] as const;
export type Currency = (typeof SUPPORTED_CURRENCIES)[number];

/**
 * Platform-wide switches, stored as ONE document keyed "platform".
 *
 *  - currency: what every price means and what Stripe is asked to charge;
 *  - isAcceptingOrders: the emergency brake - when false, browsing works but no
 *    checkout or cash order is accepted anywhere;
 *  - timezone: the IANA zone opening hours are read in.
 */
export interface IPlatformSettings extends Document {
    key: "platform";
    currency: Currency;
    isAcceptingOrders: boolean;
    timezone: string;
    /** The operating rules - see OperationalSettings in settings.types.ts. */
    commissionRate: number;
    acceptanceTimeoutMinutes: number;
    autoDispatch: boolean;
    maxDeliveriesPerDriver: number;
    dispatchRadiusKm: number;
    driverPayPerDelivery: number;
    driverPayPerKm: number;
    loyaltyEnabled: boolean;
    loyaltyPointsPerUnit: number;
    loyaltyPointValue: number;
    loyaltyMinRedeem: number;
    referralEnabled: boolean;
    referrerReward: number;
    refereeReward: number;
    requireVerifiedPhoneForCash: boolean;
    smsOrderEvents: string[];
    createdAt: Date;
    updatedAt: Date;
}

const settingsSchema = new Schema<IPlatformSettings>(
    {
        key: { type: String, enum: ["platform"], required: true, unique: true, default: "platform" },
        currency: { type: String, enum: SUPPORTED_CURRENCIES, required: true, default: "EGP" },
        isAcceptingOrders: { type: Boolean, required: true, default: true },
        timezone: { type: String, required: true, default: "Africa/Cairo" },
        commissionRate: { type: Number, required: true, min: 0, max: 0.5, default: 0.15 },
        acceptanceTimeoutMinutes: { type: Number, min: 0, max: 120, default: 10 },
        autoDispatch: { type: Boolean, default: false },
        maxDeliveriesPerDriver: { type: Number, min: 1, max: 5, default: 2 },
        dispatchRadiusKm: { type: Number, min: 1, max: 50, default: 10 },
        driverPayPerDelivery: { type: Number, min: 0, default: 0 },
        driverPayPerKm: { type: Number, min: 0, default: 0 },
        loyaltyEnabled: { type: Boolean, default: false },
        loyaltyPointsPerUnit: { type: Number, min: 0, max: 10, default: 0.1 },
        loyaltyPointValue: { type: Number, min: 0, max: 10, default: 0.1 },
        loyaltyMinRedeem: { type: Number, min: 1, default: 100 },
        referralEnabled: { type: Boolean, default: false },
        referrerReward: { type: Number, min: 0, default: 0 },
        refereeReward: { type: Number, min: 0, default: 0 },
        requireVerifiedPhoneForCash: { type: Boolean, default: false },
        smsOrderEvents: { type: [{ type: String, enum: ["processing", "ready", "out_for_delivery", "delivered", "cancelled"] }], default: undefined },
    },
    { timestamps: true }
);

export const PlatformSettings: Model<IPlatformSettings> = model<IPlatformSettings>(
    "PlatformSettings",
    settingsSchema
);
