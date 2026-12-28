import { FilterQuery, Types } from "mongoose";
import { IIssueResolution, IOrderIssue, IssueAuthorRole, IssueCategory, IssueMessage, IssuePhoto, IssueStatus, OrderIssue } from "./issue.model";
import { Page, PaginationParams, buildPaginationMeta, skipFor } from "../../common/http/pagination";

export interface IssueRecord {
    _id: Types.ObjectId;
    orderId: Types.ObjectId;
    userId: Types.ObjectId;
    restaurantId: Types.ObjectId;
    branchId: Types.ObjectId;
    category: IssueCategory;
    description: string;
    items: Array<{ productId: Types.ObjectId; name: string; quantity: number }>;
    photos?: IssuePhoto[];
    status: IssueStatus;
    resolution?: IIssueResolution;
    rejection?: { note: string; byId: Types.ObjectId; at: Date };
    lastMessageAt: Date;
    resolutionAttempts?: number;
    createdAt: Date;
    updatedAt: Date;
}

export interface IssueMessageRecord {
    _id: Types.ObjectId;
    issueId: Types.ObjectId;
    authorId: Types.ObjectId;
    authorRole: IssueAuthorRole;
    body: string;
    photos?: IssuePhoto[];
    at: Date;
}

export interface IssueCriteria {
    userId?: string;
    /** A vendor's restaurants. */
    restaurantIds?: string[];
    restaurantId?: string;
    orderId?: string;
    status?: IssueStatus;
    category?: IssueCategory;
    /** recent = latest activity first (default); oldest / newest = by when it was reported. */
    sort?: "recent" | "oldest" | "newest";
}

const oid = (v: unknown) => new Types.ObjectId(String(v));
const OPEN: IssueStatus[] = ["open", "in_review"];
/** A thread is capped: a complaint is settled in a few messages, not hundreds. */
export const MAX_MESSAGES = 100;

export const issueRepository = {
    /** Null when the order already has an issue. */
    async create(attributes: Record<string, unknown>): Promise<IssueRecord | null> {
        try {
            return (await OrderIssue.create(attributes)).toObject() as unknown as IssueRecord;
        } catch (error) {
            if ((error as { code?: number }).code === 11000) return null;
            throw error;
        }
    },

    async findById(id: string): Promise<IssueRecord | null> {
        return (await OrderIssue.findById(id).lean()) as IssueRecord | null;
    },

    async findByRefundId(refundId: string): Promise<IssueRecord | null> {
        return (await OrderIssue.findOne({ "resolution.refundId": refundId }).lean()) as IssueRecord | null;
    },

    async page(criteria: IssueCriteria, params: PaginationParams): Promise<Page<IssueRecord>> {
        // A vendor's scope, narrowed to one of its restaurants when asked; never widened.
        const { restaurantIds: scope, restaurantId: one } = criteria;
        if (scope && one && !scope.includes(one)) return { items: [], meta: buildPaginationMeta(params, 0) };
        const restaurant = one ? { restaurantId: oid(one) } : scope ? { restaurantId: { $in: scope.map(oid) } } : {};
        const filter: FilterQuery<IOrderIssue> = {
            ...(criteria.userId ? { userId: oid(criteria.userId) } : {}),
            ...restaurant,
            ...(criteria.orderId ? { orderId: oid(criteria.orderId) } : {}),
            ...(criteria.status ? { status: criteria.status } : {}),
            ...(criteria.category ? { category: criteria.category } : {}),
        };
        const order: Record<string, 1 | -1> =
            criteria.sort === "oldest" ? { createdAt: 1, _id: 1 } : criteria.sort === "newest" ? { createdAt: -1, _id: -1 } : { lastMessageAt: -1, _id: -1 };
        const [docs, total] = await Promise.all([
            OrderIssue.find(filter).sort(order).skip(skipFor(params)).limit(params.limit).lean(),
            OrderIssue.countDocuments(filter),
        ]);
        return { items: docs as unknown as IssueRecord[], meta: buildPaginationMeta(params, total) };
    },

    /** A new message: the thread moves, and a first answer from the other side puts it in review. */
    async touch(id: string, inReview: boolean): Promise<IssueRecord | null> {
        const now = new Date();
        const moved = await OrderIssue.findOneAndUpdate(
            { _id: oid(id), status: { $in: OPEN } },
            { $set: { lastMessageAt: now, ...(inReview ? { status: "in_review" } : {}) } },
            { new: true }
        ).lean();
        return moved as IssueRecord | null;
    },

    /** Takes the issue out of the open states with its resolution - one administrator wins. */
    async claimResolution(id: string, resolution: IIssueResolution): Promise<IssueRecord | null> {
        return (await OrderIssue.findOneAndUpdate(
            { _id: oid(id), status: { $in: OPEN } },
            { $set: { status: "resolved", resolution, lastMessageAt: resolution.at }, $inc: { resolutionAttempts: 1 } },
            { new: true }
        ).lean()) as IssueRecord | null;
    },

    /** Puts a claimed issue back when its money could not be moved. */
    async releaseResolution(id: string, status: IssueStatus): Promise<void> {
        await OrderIssue.updateOne({ _id: oid(id), status: "resolved" }, { $set: { status }, $unset: { resolution: 1 } });
    },

    async setRefund(id: string, refundId: string | undefined, refundStatus: "pending" | "succeeded" | "failed", amount?: number): Promise<IssueRecord | null> {
        return (await OrderIssue.findByIdAndUpdate(
            oid(id),
            {
                $set: {
                    ...(refundId ? { "resolution.refundId": refundId } : {}),
                    "resolution.refundStatus": refundStatus,
                    ...(amount !== undefined ? { "resolution.amount": amount } : {}),
                },
            },
            { new: true }
        ).lean()) as IssueRecord | null;
    },

    /** A settled refund that failed at Stripe: the issue goes back to review so it can be settled another way. */
    async reopenAfterFailedRefund(id: string): Promise<IssueRecord | null> {
        return (await OrderIssue.findOneAndUpdate({ _id: oid(id), status: "resolved" }, { $set: { status: "in_review", lastMessageAt: new Date() } }, { new: true }).lean()) as IssueRecord | null;
    },

    /** Account deletion: open issues are closed - there is nobody left to settle them with. */
    async closeOpenFor(userId: string): Promise<void> {
        await OrderIssue.updateMany(
            { userId: oid(userId), status: { $in: OPEN } },
            { $set: { status: "rejected", rejection: { note: "The customer deleted their account", byId: oid(userId), at: new Date() } } }
        );
    },

    async reject(id: string, rejection: { note: string; byId: string; at: Date }): Promise<IssueRecord | null> {
        return (await OrderIssue.findOneAndUpdate(
            { _id: oid(id), status: { $in: OPEN } },
            { $set: { status: "rejected", rejection: { ...rejection, byId: oid(rejection.byId) }, lastMessageAt: rejection.at } },
            { new: true }
        ).lean()) as IssueRecord | null;
    },

    async addMessage(issueId: string, authorId: string, authorRole: IssueAuthorRole, body: string, photos: IssuePhoto[] = []): Promise<IssueMessageRecord> {
        return (await IssueMessage.create({ issueId: oid(issueId), authorId: oid(authorId), authorRole, body, photos, at: new Date() })).toObject() as unknown as IssueMessageRecord;
    },

    async countMessages(issueId: string): Promise<number> {
        return IssueMessage.countDocuments({ issueId: oid(issueId) });
    },

    async messages(issueId: string): Promise<IssueMessageRecord[]> {
        return (await IssueMessage.find({ issueId: oid(issueId) }).sort({ at: 1, _id: 1 }).limit(MAX_MESSAGES).lean()) as unknown as IssueMessageRecord[];
    },

    /**
     * Account deletion: the customer's words and photos go, the record of what
     * was refunded stays. Answers the photos' asset ids so the files can be
     * removed too.
     */
    async scrubCustomer(userId: string): Promise<string[]> {
        const issues = await OrderIssue.find({ userId: oid(userId) }).select("_id photos").lean();
        if (issues.length === 0) return [];
        const ids = issues.map((i) => i._id);
        const messages = await IssueMessage.find({ issueId: { $in: ids }, authorRole: "customer" }).select("photos").lean();
        const assets = [...issues, ...messages].flatMap((d) => ((d as { photos?: IssuePhoto[] }).photos ?? []).map((p) => p.id));
        await OrderIssue.updateMany({ userId: oid(userId) }, { $set: { description: "[deleted]", photos: [] } });
        await IssueMessage.updateMany({ issueId: { $in: ids }, authorRole: "customer" }, { $set: { body: "[deleted]", photos: [] } });
        return assets;
    },
};
