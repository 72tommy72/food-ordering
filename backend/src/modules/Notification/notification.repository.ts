import { Types } from "mongoose";
import { Notification } from "./notification.model";
import { Page, PaginationParams, buildPaginationMeta, skipFor } from "../../common/http/pagination";

export interface NotificationRecord {
    _id: Types.ObjectId;
    userId: Types.ObjectId;
    type: string;
    title: string;
    body: string;
    translations?: { ar?: { title: string; body: string }; en?: { title: string; body: string } };
    data: { orderId?: string; orderNumber?: string; status?: string; entryId?: string; amount?: number; issueId?: string; restaurantId?: string };
    readAt?: Date;
    createdAt: Date;
}

const oid = (v: string | Types.ObjectId) => new Types.ObjectId(String(v));
const asRecords = (docs: unknown[]) => docs as NotificationRecord[];

export const notificationRepository = {
    async deleteAllFor(userId: string): Promise<void> {
        await Notification.deleteMany({ userId: oid(userId) });
    },

    async createMany(rows: Array<Omit<NotificationRecord, "_id" | "createdAt" | "readAt">>): Promise<NotificationRecord[]> {
        if (rows.length === 0) return [];
        const created = await Notification.insertMany(rows);
        return asRecords(created.map((doc) => doc.toObject()));
    },

    async pageFor(userId: string, unreadOnly: boolean, params: PaginationParams): Promise<Page<NotificationRecord>> {
        const filter: Record<string, unknown> = { userId: oid(userId) };
        if (unreadOnly) filter.readAt = { $exists: false };
        const [docs, total] = await Promise.all([
            Notification.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skipFor(params)).limit(params.limit).lean(),
            Notification.countDocuments(filter),
        ]);
        return { items: asRecords(docs), meta: buildPaginationMeta(params, total) };
    },

    async countUnread(userId: string): Promise<number> {
        return Notification.countDocuments({ userId: oid(userId), readAt: { $exists: false } });
    },

    async markRead(userId: string, id: string): Promise<boolean> {
        if (!Types.ObjectId.isValid(id)) return false;
        const found = await Notification.findOne({ _id: oid(id), userId: oid(userId) }).lean();
        if (!found) return false;
        if (!found.readAt) await Notification.updateOne({ _id: oid(id) }, { $set: { readAt: new Date() } });
        return true;
    },

    async markAllRead(userId: string): Promise<number> {
        const result = await Notification.updateMany({ userId: oid(userId), readAt: { $exists: false } }, { $set: { readAt: new Date() } });
        return result.modifiedCount;
    },
};
