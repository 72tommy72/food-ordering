import { FilterQuery, Types } from "mongoose";
import { ILedgerEntry, LedgerEntry } from "./finance.model";
import { LedgerDraft, LedgerParty, LedgerType } from "./finance.split";
import { Page, PaginationParams, buildPaginationMeta, skipFor } from "../../common/http/pagination";

export interface LedgerRecord {
    _id: Types.ObjectId;
    party: LedgerParty;
    partyId: Types.ObjectId;
    orderId?: Types.ObjectId;
    type: LedgerType;
    amount: number;
    currency: string;
    key: string;
    reference?: string;
    note?: string;
    createdBy?: Types.ObjectId;
    at: Date;
}

const oid = (v: unknown) => new Types.ObjectId(String(v));
const asRecords = (docs: unknown[]) => docs as LedgerRecord[];

export const financeRepository = {
    /** Writes entries one by one; an entry whose key already exists is skipped, not an error. Returns how many were new. */
    async book(drafts: LedgerDraft[], currency: string, extra: { createdBy?: string; reference?: string; at?: Date } = {}): Promise<number> {
        let written = 0;
        for (const d of drafts) {
            try {
                await LedgerEntry.create({
                    party: d.party,
                    partyId: oid(d.partyId),
                    ...(d.orderId ? { orderId: oid(d.orderId) } : {}),
                    type: d.type,
                    amount: d.amount,
                    currency,
                    key: d.key,
                    ...(d.note ? { note: d.note } : {}),
                    ...(extra.reference ? { reference: extra.reference } : {}),
                    ...(extra.createdBy ? { createdBy: oid(extra.createdBy) } : {}),
                    at: extra.at ?? new Date(),
                });
                written += 1;
            } catch (error) {
                if ((error as { code?: number }).code !== 11000) throw error;
            }
        }
        return written;
    },

    /** Every entry of one kind of party - folded into balances in the application. */
    async allFor(party: LedgerParty, partyIds?: string[]): Promise<LedgerRecord[]> {
        const filter: FilterQuery<ILedgerEntry> = { party };
        if (partyIds) filter.partyId = { $in: partyIds.map(oid) };
        return asRecords(await LedgerEntry.find(filter).select("partyId type amount at").lean());
    },

    async pageFor(party: LedgerParty, partyId: string, range: { from?: Date; to?: Date }, params: PaginationParams): Promise<Page<LedgerRecord>> {
        const filter: FilterQuery<ILedgerEntry> = { party, partyId: oid(partyId) };
        if (range.from || range.to) filter.at = { ...(range.from ? { $gte: range.from } : {}), ...(range.to ? { $lte: range.to } : {}) };
        const [docs, total] = await Promise.all([
            LedgerEntry.find(filter).sort({ at: -1, _id: -1 }).skip(skipFor(params)).limit(params.limit).lean(),
            LedgerEntry.countDocuments(filter),
        ]);
        return { items: asRecords(docs), meta: buildPaginationMeta(params, total) };
    },

    /** Whether anything was booked in a currency other than this one. */
    async hasEntriesOutside(currency: string): Promise<boolean> {
        return (await LedgerEntry.exists({ currency: { $ne: currency } })) !== null;
    },

    /** Which of these keys are already booked. */
    async existingKeys(keys: string[]): Promise<Set<string>> {
        if (keys.length === 0) return new Set();
        const docs = await LedgerEntry.find({ key: { $in: keys } }).select("key").lean();
        return new Set(docs.map((d) => d.key));
    },

    /** The ids of the orders whose restaurant earning was booked in a window. */
    async orderIdsBookedBetween(from: Date, to: Date): Promise<string[]> {
        const docs = await LedgerEntry.find({ type: "earning", at: { $gte: from, $lte: to } }).select("orderId").lean();
        return docs.filter((d) => d.orderId).map((d) => String(d.orderId));
    },

    /** Takes back an entry this request just wrote (a payment that turned out to overdraw). */
    async removeByKey(key: string): Promise<void> {
        await LedgerEntry.deleteOne({ key });
    },

    async findByKey(key: string): Promise<LedgerRecord | null> {
        return (await LedgerEntry.findOne({ key }).lean()) as LedgerRecord | null;
    },
};
