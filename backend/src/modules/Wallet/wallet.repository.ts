import { FilterQuery, Types } from "mongoose";
import { IWalletEntry, WalletAsset, WalletEntry, WalletEntryType } from "./wallet.model";
import { Page, PaginationParams, buildPaginationMeta, skipFor } from "../../common/http/pagination";
import { money } from "../../common/money/totals";

export interface WalletEntryRecord {
    _id: Types.ObjectId;
    userId: Types.ObjectId;
    asset: WalletAsset;
    type: WalletEntryType;
    amount: number;
    orderId?: Types.ObjectId;
    key: string;
    note?: string;
    at: Date;
}

export interface WalletDraft {
    userId: string;
    asset: WalletAsset;
    type: WalletEntryType;
    amount: number;
    key: string;
    orderId?: string;
    note?: string;
    createdBy?: string;
}

const oid = (v: unknown) => new Types.ObjectId(String(v));

export const walletRepository = {
    /** Books entries; one whose key is already booked is skipped. Answers how many were new. */
    async book(drafts: WalletDraft[]): Promise<number> {
        let written = 0;
        for (const d of drafts) {
            try {
                await WalletEntry.create({
                    userId: oid(d.userId),
                    asset: d.asset,
                    type: d.type,
                    amount: d.amount,
                    key: d.key,
                    ...(d.orderId ? { orderId: oid(d.orderId) } : {}),
                    ...(d.note ? { note: d.note } : {}),
                    ...(d.createdBy ? { createdBy: oid(d.createdBy) } : {}),
                    at: new Date(),
                });
                written += 1;
            } catch (error) {
                if ((error as { code?: number }).code !== 11000) throw error;
            }
        }
        return written;
    },

    async balance(userId: unknown, asset: WalletAsset): Promise<number> {
        const docs = await WalletEntry.find({ userId: oid(userId), asset }).select("amount").lean();
        return money(docs.reduce((sum, d) => sum + d.amount, 0));
    },

    async page(userId: string, asset: WalletAsset | undefined, params: PaginationParams): Promise<Page<WalletEntryRecord>> {
        const filter: FilterQuery<IWalletEntry> = { userId: oid(userId), ...(asset ? { asset } : {}) };
        const [docs, total] = await Promise.all([
            WalletEntry.find(filter).sort({ at: -1, _id: -1 }).skip(skipFor(params)).limit(params.limit).lean(),
            WalletEntry.countDocuments(filter),
        ]);
        return { items: docs as unknown as WalletEntryRecord[], meta: buildPaginationMeta(params, total) };
    },

    /** Money credited to the customer for an order outside its payment - complaint credits. */
    async creditedForOrder(orderId: unknown): Promise<number> {
        const docs = await WalletEntry.find({ orderId: oid(orderId), asset: "money", type: "issue_credit" }).select("amount").lean();
        return money(docs.reduce((sum, d) => sum + d.amount, 0));
    },

    /** What the wallet paid towards an order, net of what came back to it (order payments and order refunds only). */
    async netPaidForOrder(orderId: unknown): Promise<number> {
        const docs = await WalletEntry.find({ orderId: oid(orderId), asset: "money", type: { $in: ["order_payment", "order_refund"] } }).select("amount").lean();
        return money(-docs.reduce((sum, d) => sum + d.amount, 0));
    },

    async findByKey(key: string): Promise<{ amount: number } | null> {
        return (await WalletEntry.findOne({ key }).select("amount").lean()) as { amount: number } | null;
    },

    async exists(key: string): Promise<boolean> {
        return (await WalletEntry.exists({ key })) !== null;
    },

    async removeByKey(key: string): Promise<void> {
        await WalletEntry.deleteOne({ key });
    },

    /** Whether any wallet has ever held money (the platform currency is then fixed). */
    async holdsMoney(): Promise<boolean> {
        return (await WalletEntry.exists({ asset: "money" })) !== null;
    },

    /** What this person has received overall: money credits that were not their own refunds, and loyalty points earned. */
    async lifetime(userId: string): Promise<{ savings: number; pointsEarned: number; referralMoney: number }> {
        const rows = await WalletEntry.aggregate<{ _id: { asset: string; type: string }; total: number }>([
            { $match: { userId: oid(userId), amount: { $gt: 0 } } },
            { $group: { _id: { asset: "$asset", type: "$type" }, total: { $sum: "$amount" } } },
        ]);
        const sum = (pick: (r: (typeof rows)[number]) => boolean) => money(rows.filter(pick).reduce((n, r) => n + r.total, 0));
        return {
            savings: sum((r) => r._id.asset === "money" && ["referral", "points_redeemed", "issue_credit", "admin_adjustment"].includes(r._id.type)),
            pointsEarned: sum((r) => r._id.asset === "points" && r._id.type === "points_earned"),
            referralMoney: sum((r) => r._id.asset === "money" && r._id.type === "referral"),
        };
    },

    /** How many invitations have already paid this person as the one who invited. */
    async countReferrerRewards(userId: string): Promise<number> {
        return WalletEntry.countDocuments({ userId: oid(userId), type: "referral", key: { $regex: ":referrer$", $options: "" } });
    },
};
