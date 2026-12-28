import { FilterQuery, Types } from "mongoose";
import { AuditEvent, IAuditEvent } from "./audit.model";
import { ListAuditQuery } from "./audit.types";
import type { UserRole } from "../Auth/auth.model";
import { Page, PaginationParams, buildPaginationMeta, skipFor } from "../../common/http/pagination";

export interface AuditEventRecord {
    _id: Types.ObjectId;
    actorId: Types.ObjectId;
    actorRole: UserRole | "system";
    action: string;
    entity: string;
    entityId: string;
    fields: string[];
    at: Date;
}

const asRecords = (docs: unknown[]): AuditEventRecord[] => docs as AuditEventRecord[];

export const auditRepository = {
    async create(event: Omit<AuditEventRecord, "_id">): Promise<void> {
        await AuditEvent.create(event);
    },

    async findPage(query: ListAuditQuery): Promise<Page<AuditEventRecord>> {
        const filter: FilterQuery<IAuditEvent> = {};
        if (query.entity) filter.entity = query.entity;
        if (query.action) filter.action = query.action;
        if (query.entityId) filter.entityId = query.entityId;
        if (query.actorId) filter.actorId = new Types.ObjectId(query.actorId);
        if (query.from || query.to) {
            filter.at = {
                ...(query.from ? { $gte: query.from } : {}),
                ...(query.to ? { $lte: query.to } : {}),
            };
        }

        const pagination: PaginationParams = { page: query.page, limit: query.limit };
        const [docs, total] = await Promise.all([
            AuditEvent.find(filter)
                .sort({ at: -1, _id: -1 })
                .skip(skipFor(pagination))
                .limit(pagination.limit)
                .lean(),
            AuditEvent.countDocuments(filter),
        ]);
        return { items: asRecords(docs), meta: buildPaginationMeta(pagination, total) };
    },
};
