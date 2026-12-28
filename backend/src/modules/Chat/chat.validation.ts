import Joi from "joi";
import { isValidIdObject } from "../../middlewares/validation.middleware";

const objectId = () => Joi.string().custom(isValidIdObject);

export const chatOrderSchema = Joi.object({ orderId: objectId().required() });

export const chatMessageSchema = Joi.object({ orderId: objectId().required(), body: Joi.string().trim().min(1).max(500).required() });
