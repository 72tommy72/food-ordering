import { Types } from "mongoose";
import { auditRepository } from "./audit.repository";
import { toAuditEventResponse } from "./audit.mapper";
import { AuditEntity, AuditListResponse, ListAuditQuery } from "./audit.types";
import { Actor } from "../../common/types/actor";
import logger from "../../utils/logger";

/**
 * Records an operator action after it succeeded.
 *
 * Best-effort by contract: it NEVER throws. The action it describes has already
 * happened, and failing the caller's request because the trail could not be
 * written would report a success as a failure. A write that fails is logged at
 * error level with everything needed to reconstruct it - which is the audit
 * trail of last resort.
 *
 * `fields` are field NAMES. Callers pass `Object.keys(attributes)` of what they
 * wrote; no value ever reaches this function.
 */
export async function recordAudit(
    actor: Actor,
    action: string,
    entity: AuditEntity,
    entityId: string,
    fields: readonly string[] = []
): Promise<void> {
    try {
        await auditRepository.create({
            actorId: new Types.ObjectId(actor.id),
            actorRole: actor.role,
            action,
            entity,
            entityId: String(entityId),
            fields: [...new Set(fields)].sort(),
            at: new Date(),
        });
    } catch (error) {
        logger.error(
            `Audit write failed: ${actor.role} ${actor.id} ${action} ${entity}/${entityId} [${fields.join(",")}]: ${(error as Error).message}`
        );
    }
}

export async function listAuditEvents(query: ListAuditQuery): Promise<AuditListResponse> {
    const page = await auditRepository.findPage(query);
    return { events: page.items.map(toAuditEventResponse), pagination: page.meta };
}
