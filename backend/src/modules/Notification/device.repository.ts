import { Types } from "mongoose";
import { DevicePlatform, DeviceToken } from "./device.model";

export interface DeviceRecord {
    _id: Types.ObjectId;
    userId: Types.ObjectId;
    token: string;
    platform: DevicePlatform;
    lastSeenAt: Date;
    createdAt: Date;
}

const oid = (v: unknown) => new Types.ObjectId(String(v));

/** A person's newest devices are kept; beyond this many, the oldest are dropped. */
export const MAX_DEVICES_PER_USER = 10;

export const deviceRepository = {
    /** Registers (or re-registers) a token for this account, taking it from any other account. */
    async register(userId: string, token: string, platform: DevicePlatform, sessionDigest?: string): Promise<DeviceRecord> {
        const now = new Date();
        const doc = await DeviceToken.findOneAndUpdate(
            { token },
            { $set: { userId: oid(userId), platform, lastSeenAt: now, ...(sessionDigest ? { sessionDigest } : {}) }, $setOnInsert: { token } },
            { new: true, upsert: true }
        ).lean();

        const extra = await DeviceToken.find({ userId: oid(userId) }).sort({ lastSeenAt: -1, _id: -1 }).skip(MAX_DEVICES_PER_USER).select("_id").lean();
        if (extra.length) await DeviceToken.deleteMany({ _id: { $in: extra.map((d) => d._id) } });
        return doc as unknown as DeviceRecord;
    },

    async removeForUser(userId: string, token: string): Promise<boolean> {
        const res = await DeviceToken.deleteOne({ userId: oid(userId), token });
        return res.deletedCount > 0;
    },

    /** The devices registered from one sign-in - on signing that session out. */
    async removeForSession(userId: unknown, sessionDigest: string): Promise<void> {
        await DeviceToken.deleteMany({ userId: oid(userId), sessionDigest });
    },

    /** Every device except the ones registered from this sign-in - on a password change. */
    async removeAllButSession(userId: unknown, keepDigest: string): Promise<void> {
        await DeviceToken.deleteMany({ userId: oid(userId), sessionDigest: { $ne: keepDigest } });
    },

    async removeAllForUser(userId: unknown): Promise<number> {
        const res = await DeviceToken.deleteMany({ userId: oid(userId) });
        return res.deletedCount;
    },

    async removeTokens(tokens: string[]): Promise<void> {
        if (tokens.length) await DeviceToken.deleteMany({ token: { $in: tokens } });
    },

    async tokensFor(userIds: unknown[]): Promise<Array<{ userId: string; token: string }>> {
        if (userIds.length === 0) return [];
        const docs = await DeviceToken.find({ userId: { $in: userIds.map(oid) } }).select("userId token").lean();
        return docs.map((d) => ({ userId: String(d.userId), token: d.token }));
    },

    /** Devices nobody has registered again for this long are almost certainly gone. */
    async removeNotSeenSince(cutoff: Date): Promise<number> {
        const res = await DeviceToken.deleteMany({ lastSeenAt: { $lt: cutoff } });
        return res.deletedCount;
    },

    async countFor(userId: string): Promise<number> {
        return DeviceToken.countDocuments({ userId: oid(userId) });
    },
};
