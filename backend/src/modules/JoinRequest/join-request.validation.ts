import Joi from "joi";
import { arabicText } from "../../common/i18n/arabic";
import { isValidIdObject } from "../../middlewares/validation.middleware";
import { DEFAULT_LIMIT, DEFAULT_PAGE, MAX_LIMIT } from "../../common/http/pagination";
import { CUISINES } from "../Restaurant/restaurant.types";
import { JOIN_REQUEST_STATUSES } from "./join-request.model";

const objectId = () => Joi.string().custom(isValidIdObject);
const cuisines = () => Joi.array().items(Joi.string().lowercase().valid(...CUISINES)).min(1).max(5);

export const submitJoinRequestSchema = Joi.object({
    restaurantName: Joi.string().trim().min(2).max(100).required(),
    restaurantNameAr: arabicText(100),
    cuisines: cuisines().required(),
    city: Joi.string().trim().min(2).max(60).required(),
    branchCount: Joi.number().integer().min(1).max(500).default(1),
    contactName: Joi.string().trim().min(2).max(80).required(),
    email: Joi.string().email({ minDomainSegments: 2, tlds: { allow: false } }).lowercase().trim().max(254).required(),
    phone: Joi.string().trim().min(6).max(30).pattern(/^[+\d][\d\s()-]*$/).required().messages({ "string.pattern.base": "Phone may contain digits, spaces, (), - and a leading +" }),
    message: Joi.string().trim().max(1000).allow(""),
    language: Joi.string().valid("en", "ar").default("en"),
});

export const listJoinRequestsSchema = Joi.object({
    page: Joi.number().integer().min(1).default(DEFAULT_PAGE),
    limit: Joi.number().integer().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
    status: Joi.string().valid(...JOIN_REQUEST_STATUSES),
    q: Joi.string().trim().min(2).max(80),
});

export const joinRequestIdSchema = Joi.object({ id: objectId().required() });

export const approveJoinRequestSchema = Joi.object({
    id: objectId().required(),
    name: Joi.string().trim().min(2).max(100),
    nameAr: arabicText(100),
    cuisines: cuisines(),
    commissionRate: Joi.number().min(0).max(0.5).allow(null),
});

export const rejectJoinRequestSchema = Joi.object({
    id: objectId().required(),
    reason: Joi.string().trim().min(3).max(500).required(),
});
