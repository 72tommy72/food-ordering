import { Document, Model, Schema, Types, model } from "mongoose";
import { USER_ROLES, UserRole } from "../Auth/auth.model";

/**
 * One operator action, recorded after it succeeded.
 *
 * It stores WHO did WHAT to WHICH record and the NAMES of the fields that were
 * written - never their values. A price change is recorded as `["price"]`, not
 * as the old and new price, and a role change as `["role"]`. That keeps personal
 * and commercial data out of a collection whose whole purpose is to be read by
 * more people than the data itself, and it is enough to answer "who changed
 * this, and when".
 */
export interface IAuditEvent extends Document {
    actorId: Types.ObjectId;
    /** An account role, or "system" for the platform acting on its own (scheduled jobs). */
    actorRole: UserRole | "system";
    action: string;
    entity: string;
    entityId: string;
    fields: string[];
    at: Date;
}

const auditEventSchema = new Schema<IAuditEvent>(
    {
        actorId: { type: Schema.Types.ObjectId, ref: "User", required: true },
        actorRole: { type: String, enum: [...USER_ROLES, "system"], required: true },
        action: { type: String, required: true, trim: true },
        entity: { type: String, required: true, trim: true },
        entityId: { type: String, required: true },
        fields: { type: [String], default: [] },
        at: { type: Date, required: true, default: () => new Date() },
    },
    { versionKey: false }
);

// Newest first, optionally narrowed by entity or actor - the three ways the
// audit screen filters.
auditEventSchema.index({ at: -1, _id: -1 });
auditEventSchema.index({ entity: 1, at: -1 });
auditEventSchema.index({ actorId: 1, at: -1 });

export const AuditEvent: Model<IAuditEvent> = model<IAuditEvent>("AuditEvent", auditEventSchema);
