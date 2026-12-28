import Joi from "joi";
import { isValidIdObject } from "../../middlewares/validation.middleware";

const objectId = () => Joi.string().custom(isValidIdObject);

/** One to five stars per side, and one comment for the whole thing. */
export const rateOrderSchema = Joi.object<{ id: string; restaurant?: number; driver?: number; customer?: number; comment?: string }>({
    id: objectId().required(),
    restaurant: Joi.number().integer().min(1).max(5),
    driver: Joi.number().integer().min(1).max(5),
    customer: Joi.number().integer().min(1).max(5),
    comment: Joi.string().trim().max(500).allow(""),
}).or("restaurant", "driver", "customer");

export const orderIdSchema = Joi.object<{ id: string }>({ id: objectId().required() });
