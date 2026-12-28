import type { UserRole } from "../Auth/auth.model";
import type { PaginationMeta, PaginationParams } from "../../common/http/pagination";

/** Every entity an audit event can name - a closed list, so the filter is too. */
export const AUDIT_ENTITIES = [
    "user",
    "driver",
    "restaurant",
    "branch",
    "product",
    "category",
    "coupon",
    "zone",
    "settings",
    "order",
    "review",
    "finance",
    "banner",
    "job",
    "wallet",
    "issue",
    "section",
    "join_request",
] as const;
export type AuditEntity = (typeof AUDIT_ENTITIES)[number];

export interface ListAuditQuery extends PaginationParams {
    entity?: AuditEntity;
    action?: string;
    actorId?: string;
    entityId?: string;
    from?: Date;
    to?: Date;
}

export interface AuditEventResponse {
    _id: string;
    actorId: string;
    actorRole: UserRole | "system";
    action: string;
    entity: string;
    entityId: string;
    /** Names of the fields the action wrote. Never their values. */
    fields: string[];
    at: string;
}

export interface AuditListResponse {
    events: AuditEventResponse[];
    pagination: PaginationMeta;
}
