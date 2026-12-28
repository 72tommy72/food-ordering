import Joi from "joi";
import { isValidIdObject } from "../../middlewares/validation.middleware";
import { DEFAULT_LIMIT, DEFAULT_PAGE, MAX_LIMIT } from "../../common/http/pagination";
import { DEVICE_PLATFORMS } from "./device.model";

export const listNotificationsSchema = Joi.object({
    page: Joi.number().integer().min(1).default(DEFAULT_PAGE),
    limit: Joi.number().integer().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
    unreadOnly: Joi.boolean().default(false),
    /** The language the reader's app is in, so the feed follows the toggle rather than the stored text. */
    lang: Joi.string().valid("ar", "en"),
});

export const notificationIdSchema = Joi.object({ id: Joi.string().custom(isValidIdObject).required() });

/** An FCM registration token: long, URL-safe. */
const deviceToken = () => Joi.string().trim().min(20).max(4096).pattern(/^[A-Za-z0-9_:\-.]+$/).messages({ "string.pattern.base": "token must be the FCM registration token" });

export const registerDeviceSchema = Joi.object({
    token: deviceToken().required(),
    platform: Joi.string().valid(...DEVICE_PLATFORMS).required(),
});

export const deviceTokenSchema = Joi.object({ token: deviceToken().required() });
