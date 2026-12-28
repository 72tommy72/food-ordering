import Joi from "joi";
import { isValidIdObject } from "../../middlewares/validation.middleware";

const objectId = () => Joi.string().custom(isValidIdObject);
const email = () => Joi.string().email({ minDomainSegments: 2, tlds: { allow: false } }).lowercase().trim().max(254);
/** The link's token: 32 URL-safe characters as issued; a little room either side. */
const token = () => Joi.string().trim().min(20).max(200);

export const teamRestaurantSchema = Joi.object({ restaurantId: objectId().required() });

export const inviteSchema = Joi.object({ restaurantId: objectId().required(), email: email().required() });

export const invitationIdSchema = Joi.object({ restaurantId: objectId().required(), invitationId: objectId().required() });

export const memberSchema = Joi.object({ restaurantId: objectId().required(), userId: objectId().required() });

export const previewSchema = Joi.object({ token: token().required() });

export const acceptSchema = Joi.object({
    token: token().required(),
    /** Required when the signed-in account is a customer account: it becomes a restaurant account. */
    switchAccount: Joi.boolean(),
});
