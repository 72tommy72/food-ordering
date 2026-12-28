import { Types } from "mongoose";
import { Favorite, FavoriteKind } from "./favorite.model";

export interface FavoriteRecord {
    _id: Types.ObjectId;
    userId: Types.ObjectId;
    kind: FavoriteKind;
    targetId: Types.ObjectId;
    createdAt: Date;
}

const oid = (value: string) => new Types.ObjectId(value);

export const favoriteRepository = {
    async deleteAllFor(userId: string): Promise<void> {
        await Favorite.deleteMany({ userId: oid(userId) });
    },

    async listFor(userId: string, kind?: FavoriteKind): Promise<FavoriteRecord[]> {
        const filter: Record<string, unknown> = { userId: oid(userId) };
        if (kind) filter.kind = kind;
        return (await Favorite.find(filter).sort({ createdAt: -1, _id: -1 }).lean()) as unknown as FavoriteRecord[];
    },

    async countFor(userId: string): Promise<number> {
        return Favorite.countDocuments({ userId: oid(userId) });
    },

    async exists(userId: string, kind: FavoriteKind, targetId: string): Promise<boolean> {
        return (await Favorite.exists({ userId: oid(userId), kind, targetId: oid(targetId) })) !== null;
    },

    /** Idempotent: a concurrent duplicate hits the unique index and is treated as success. */
    async add(userId: string, kind: FavoriteKind, targetId: string): Promise<void> {
        try {
            await Favorite.create({ userId: oid(userId), kind, targetId: oid(targetId) });
        } catch (error) {
            if ((error as { code?: number }).code !== 11000) throw error;
        }
    },

    async remove(userId: string, kind: FavoriteKind, targetId: string): Promise<boolean> {
        const result = await Favorite.deleteOne({ userId: oid(userId), kind, targetId: oid(targetId) });
        return result.deletedCount > 0;
    },
};
