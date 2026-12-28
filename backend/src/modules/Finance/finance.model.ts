import { Document, Model, Schema, Types, model } from "mongoose";
import { LEDGER_TYPES } from "./finance.split";
import type { LedgerParty, LedgerType } from "./finance.split";

/**
 * One movement of money between the platform and a restaurant or a driver.
 * Signed from the party's side: positive means the platform owes them more
 * (an earning, a tip, cash they handed in), negative means they owe the
 * platform more (cash they kept, a payout they were sent). A party's balance
 * is the sum of its entries - nothing else is stored.
 */
export interface ILedgerEntry extends Document {
    party: LedgerParty;
    partyId: Types.ObjectId;
    orderId?: Types.ObjectId;
    type: LedgerType;
    amount: number;
    currency: string;
    /** Unique: an order's entries, or one recorded payment, can never be booked twice. */
    key: string;
    reference?: string;
    note?: string;
    createdBy?: Types.ObjectId;
    at: Date;
}

const ledgerSchema = new Schema<ILedgerEntry>({
    party: { type: String, enum: ["restaurant", "driver"], required: true },
    partyId: { type: Schema.Types.ObjectId, required: true },
    orderId: { type: Schema.Types.ObjectId, ref: "Order" },
    type: { type: String, enum: LEDGER_TYPES, required: true },
    amount: { type: Number, required: true },
    currency: { type: String, required: true },
    key: { type: String, required: true, unique: true },
    reference: { type: String, trim: true, maxlength: 100 },
    note: { type: String, trim: true, maxlength: 300 },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    at: { type: Date, required: true, default: () => new Date() },
});

// A party's statement, newest first.
ledgerSchema.index({ party: 1, partyId: 1, at: -1 });

export const LedgerEntry: Model<ILedgerEntry> = model<ILedgerEntry>("LedgerEntry", ledgerSchema);
