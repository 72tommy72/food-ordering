import Joi from "joi";
import { isValidIdObject } from "../../middlewares/validation.middleware";
import { DEFAULT_LIMIT, DEFAULT_PAGE, MAX_LIMIT } from "../../common/http/pagination";
import { AUDIT_ENTITIES, ListAuditQuery } from "./audit.types";

export const listAuditSchema = Joi.object<ListAuditQuery>({
    page: Joi.number().integer().min(1).default(DEFAULT_PAGE),
    limit: Joi.number().integer().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
    entity: Joi.string().valid(...AUDIT_ENTITIES),
    action: Joi.string().trim().max(60),
    actorId: Joi.string().custom(isValidIdObject),
    entityId: Joi.string().trim().max(60),
    from: Joi.date().iso(),
    // Either bound may be given alone; together, `to` may not precede `from`.
    to: Joi.date().iso().when("from", { is: Joi.exist(), then: Joi.date().min(Joi.ref("from")) }),
});
