import { AUDIT_ENTITIES } from "../modules/Audit/audit.types";
import { op, pagingQuery, paginationExample } from "./builder";

export const auditDocs = {
    "/audit": {
        get: op({
            tag: "Audit",
            summary: "Operator action log",
            description:
                "Every successful write by an administrator or vendor: who, what action, which record, and the " +
                "NAMES of the fields written - never their values. Newest first.",
            roles: ["admin"],
            query: [
                ...pagingQuery(),
                {
                    name: "entity",
                    schema: {
                        type: "string",
                        enum: [...AUDIT_ENTITIES],
                    },
                },
                { name: "action", schema: { type: "string" }, description: "e.g. `product.update`" },
                { name: "actorId", schema: { type: "string" } },
                { name: "entityId", schema: { type: "string" } },
                { name: "from", schema: { type: "string", format: "date-time" } },
                { name: "to", schema: { type: "string", format: "date-time" } },
            ],
            ok: {
                description: "One page of audit events",
                example: {
                    events: [
                        {
                            _id: "665f1a119a3e4d0012ab3499",
                            actorId: "665f1a119a3e4d0012ab3400",
                            actorRole: "admin",
                            action: "product.update",
                            entity: "product",
                            entityId: "665f1a119a3e4d0012ab3410",
                            fields: ["price"],
                            at: "2026-03-01T10:00:00.000Z",
                        },
                    ],
                    pagination: paginationExample,
                },
            },
        }),
    },
};

export default auditDocs;
