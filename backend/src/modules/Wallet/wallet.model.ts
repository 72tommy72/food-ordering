import { Document, Model, Schema, Types, model } from "mongoose";

export const WALLET_ASSETS = ["money", "points"] as const;
export type WalletAsset = (typeof WALLET_ASSETS)[number];

export const WALLET_ENTRY_TYPES = [
    "order_payment", // money spent on an order
    "order_refund", // money back when that order was cancelled
    "issue_credit", // support resolved a problem with a credit
    "referral", // an invitation paid off
    "points_redeemed", // points turned into money (money +, points -)
    "points_earned", // loyalty points for a delivered order
    "admin_adjustment",
    "forfeit", // the account was deleted
    "tip", // a tip given after delivery
] as const;
export type WalletEntryType = (typeof WALLET_ENTRY_TYPES)[number];

/**
 * One movement in a customer's wallet: money (in the platform currency) or
 * loyalty points. Signed: positive adds to the balance, negative takes from
 * it. A balance is the sum of the entries - nothing else is stored - and every
 * entry has a unique key, so the same credit or debit can never be booked twice.
 */
export interface IWalletEntry extends Document {
    userId: Types.ObjectId;
    asset: WalletAsset;
    type: WalletEntryType;
    amount: number;
    orderId?: Types.ObjectId;
    key: string;
    note?: string;
    createdBy?: Types.ObjectId;
    at: Date;
}

const walletEntrySchema = new Schema<IWalletEntry>(
    {
        userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
        asset: { type: String, enum: WALLET_ASSETS, required: true },
        type: { type: String, enum: WALLET_ENTRY_TYPES, required: true },
        amount: { type: Number, required: true },
        orderId: { type: Schema.Types.ObjectId, ref: "Order" },
        key: { type: String, required: true, unique: true },
        note: { type: String, trim: true, maxlength: 300 },
        createdBy: { type: Schema.Types.ObjectId, ref: "User" },
        at: { type: Date, required: true, default: () => new Date() },
    },
    { versionKey: false }
);

walletEntrySchema.index({ userId: 1, asset: 1, at: -1 });

export const WalletEntry: Model<IWalletEntry> = model<IWalletEntry>("WalletEntry", walletEntrySchema);
