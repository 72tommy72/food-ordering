import { AuditEventRecord } from "./audit.repository";
import { AuditEventResponse } from "./audit.types";

export const toAuditEventResponse = (record: AuditEventRecord): AuditEventResponse => ({
    _id: String(record._id),
    actorId: String(record.actorId),
    actorRole: record.actorRole,
    action: record.action,
    entity: record.entity,
    entityId: record.entityId,
    fields: [...(record.fields ?? [])],
    at: record.at.toISOString(),
});
