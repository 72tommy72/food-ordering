import { Types } from "mongoose";
import { IRating, Rating, RatingTarget } from "./rating.model";

export type RatingRecord = Omit<IRating, keyof import("mongoose").Document> & { _id: Types.ObjectId };
const oid = (value: unknown) => new Types.ObjectId(String(value));

export const ratingRepository = {
    /** Writes a side's ratings for one order; a second attempt by the same side writes nothing. */
    async createMany(rows: Array<Partial<IRating>>): Promise<number> {
        if (rows.length === 0) return 0;
        const result = await Rating.insertMany(rows, { ordered: false }).catch((error: { code?: number; writeErrors?: unknown[] }) => {
            // A duplicate means this side already rated: the unique index refused it.
            if (error?.code === 11000 || Array.isArray(error?.writeErrors)) return [];
            throw error;
        });
        return Array.isArray(result) ? result.length : 0;
    },

    async forOrder(orderId: unknown): Promise<RatingRecord[]> {
        return (await Rating.find({ orderId: oid(orderId) }).lean()) as unknown as RatingRecord[];
    },

    async bySide(orderId: unknown, byId: unknown): Promise<RatingRecord[]> {
        return (await Rating.find({ orderId: oid(orderId), byId: oid(byId) }).lean()) as unknown as RatingRecord[];
    },

    /** Every score one target received, newest first - what an aggregate is folded from. */
    async scoresFor(target: RatingTarget, targetId: unknown): Promise<number[]> {
        const docs = await Rating.find({ target, targetId: oid(targetId) }).select("score").lean();
        return docs.map((d) => (d as { score: number }).score);
    },

    async commentsFor(target: RatingTarget, targetId: unknown, limit: number): Promise<Array<{ score: number; comment: string; at: Date; byId: Types.ObjectId }>> {
        const docs = await Rating.find({ target, targetId, comment: { $exists: true, $ne: "" } })
            .sort({ at: -1 })
            .limit(limit)
            .select("score comment at byId")
            .lean();
        return docs as unknown as Array<{ score: number; comment: string; at: Date; byId: Types.ObjectId }>;
    },
};
