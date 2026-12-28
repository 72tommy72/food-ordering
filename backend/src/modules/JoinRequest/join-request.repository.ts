import { FilterQuery, Types } from "mongoose";
import { IJoinRequest, JoinRequest, JoinRequestStatus } from "./join-request.model";
import { Cuisine } from "../Restaurant/restaurant.types";
import { Page, PaginationParams, buildPaginationMeta, skipFor } from "../../common/http/pagination";
import { containsPattern } from "../Search/search.query";

export interface JoinRequestRecord {
    _id: Types.ObjectId;
    restaurantName: string;
    restaurantNameAr?: string | null;
    cuisines: Cuisine[];
    city: string;
    branchCount: number;
    contactName: string;
    email: string;
    phone: string;
    message?: string;
    language: "en" | "ar";
    status: JoinRequestStatus;
    decidedBy?: Types.ObjectId;
    decidedAt?: Date;
    rejectionReason?: string;
    restaurantId?: Types.ObjectId;
    createdAt: Date;
    updatedAt: Date;
}

const oid = (value: unknown) => new Types.ObjectId(String(value));
const asRecord = (doc: unknown) => doc as JoinRequestRecord;

export type JoinRequestAttributes = Omit<JoinRequestRecord, "_id" | "status" | "decidedBy" | "decidedAt" | "rejectionReason" | "restaurantId" | "createdAt" | "updatedAt">;

export const joinRequestRepository = {
    async create(attributes: JoinRequestAttributes): Promise<JoinRequestRecord> {
        return asRecord((await JoinRequest.create({ ...attributes, status: "pending" })).toObject());
    },

    async findById(id: string): Promise<JoinRequestRecord | null> {
        if (!Types.ObjectId.isValid(id)) return null;
        const found = await JoinRequest.findById(oid(id)).lean();
        return found ? asRecord(found) : null;
    },

    async hasPendingFor(email: string): Promise<boolean> {
        return (await JoinRequest.exists({ email: email.toLowerCase(), status: "pending" })) !== null;
    },

    async page(query: PaginationParams & { status?: JoinRequestStatus; q?: string }): Promise<Page<JoinRequestRecord>> {
        const filter: FilterQuery<IJoinRequest> = {};
        if (query.status) filter.status = query.status;
        if (query.q) {
            const pattern = containsPattern(query.q);
            filter.$or = [{ restaurantName: pattern }, { restaurantNameAr: pattern }, { contactName: pattern }, { email: pattern }, { city: pattern }];
        }
        const [docs, total] = await Promise.all([
            JoinRequest.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skipFor(query)).limit(query.limit).lean(),
            JoinRequest.countDocuments(filter),
        ]);
        return { items: docs.map(asRecord), meta: buildPaginationMeta(query, total) };
    },

    /** Moves a PENDING request to its decision - exactly once; null when it was already decided. */
    async decide(id: string, decision: { status: "approved" | "rejected"; decidedBy: string; rejectionReason?: string }): Promise<JoinRequestRecord | null> {
        if (!Types.ObjectId.isValid(id)) return null;
        const updated = await JoinRequest.findOneAndUpdate(
            { _id: oid(id), status: "pending" },
            { $set: { status: decision.status, decidedBy: oid(decision.decidedBy), decidedAt: new Date(), ...(decision.rejectionReason ? { rejectionReason: decision.rejectionReason } : {}) } },
            { new: true }
        ).lean();
        return updated ? asRecord(updated) : null;
    },

    /** Undoes an approval whose restaurant could not be created, so it can be tried again. */
    async reopen(id: string): Promise<void> {
        await JoinRequest.updateOne({ _id: oid(id), status: "approved", restaurantId: { $exists: false } }, { $set: { status: "pending" }, $unset: { decidedBy: 1, decidedAt: 1 } });
    },

    async linkRestaurant(id: string, restaurantId: string): Promise<JoinRequestRecord | null> {
        const updated = await JoinRequest.findOneAndUpdate({ _id: oid(id) }, { $set: { restaurantId: oid(restaurantId) } }, { new: true }).lean();
        return updated ? asRecord(updated) : null;
    },

    async countPending(): Promise<number> {
        return JoinRequest.countDocuments({ status: "pending" });
    },
};
