import Joi from "joi";
import { isValidIdObject } from "../../middlewares/validation.middleware";
import { DEFAULT_LIMIT, DEFAULT_PAGE, MAX_LIMIT } from "../../common/http/pagination";
import { arabicText } from "../../common/i18n/arabic";
import { polygonArea } from "../../common/geo";
import { ListZonesQuery, ManageZonesQuery, QuoteQuery, ZoneInput, ZoneUpdateInput } from "./delivery.types";

const objectId = () => Joi.string().custom(isValidIdObject);

/** 3-200 corners, not all on one line; null clears it (update). */
const boundary = () =>
    Joi.array()
        .items(Joi.object({ lat: Joi.number().min(-90).max(90).required(), lng: Joi.number().min(-180).max(180).required() }))
        .min(3)
        .max(200)
        .custom((points: Array<{ lat: number; lng: number }>, helpers) => (polygonArea(points) > 1e-10 ? points : helpers.message({ custom: "The area must enclose some space - its corners cannot all lie on one line" })));
const money = () => Joi.number().min(0).precision(2);

export const zoneIdSchema = Joi.object<{ id: string }>({ id: objectId().required() });

export const listZonesSchema = Joi.object<ListZonesQuery>({
    city: Joi.string().trim().min(2).max(60),
});

export const manageZonesSchema = Joi.object<ManageZonesQuery>({
    page: Joi.number().integer().min(1).default(DEFAULT_PAGE),
    limit: Joi.number().integer().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
    city: Joi.string().trim().min(2).max(60),
    isActive: Joi.boolean(),
});

export const createZoneSchema = Joi.object<ZoneInput>({
    name: Joi.string().trim().min(2).max(60).required(),
    nameAr: arabicText(60),
    city: Joi.string().trim().min(2).max(60).required(),
    fee: money().required(),
    minimumOrder: money().default(0),
    etaMinutes: Joi.number().integer().min(1).max(240).default(30),
    isActive: Joi.boolean(),
    boundary: boundary(),
});

export const updateZoneSchema = Joi.object<ZoneUpdateInput & { id: string }>({
    id: objectId().required(),
    name: Joi.string().trim().min(2).max(60),
    nameAr: arabicText(60),
    city: Joi.string().trim().min(2).max(60),
    fee: money(),
    minimumOrder: money(),
    etaMinutes: Joi.number().integer().min(1).max(240),
    isActive: Joi.boolean(),
    boundary: boundary().allow(null),
}).min(2);

export const locateZoneSchema = Joi.object({
    lat: Joi.number().min(-90).max(90).required(),
    lng: Joi.number().min(-180).max(180).required(),
});

export const quoteSchema = Joi.object<QuoteQuery>({
    branchId: objectId().required(),
    zoneId: objectId().required(),
});
