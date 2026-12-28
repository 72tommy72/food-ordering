import Joi from "joi";
import { Types } from "mongoose";
import { isValidIdObject } from "../../middlewares/validation.middleware";
import { DEFAULT_LIMIT, DEFAULT_PAGE, MAX_LIMIT } from "../../common/http/pagination";
import { arabicText } from "../../common/i18n/arabic";
import { BANNER_LINKS } from "./banner.model";
import { BANNER_STATUSES } from "./banner.types";

const objectId = () => Joi.string().custom(isValidIdObject);
const date = () => Joi.date().iso().min("2000-01-01T00:00:00Z").max("9999-12-31T23:59:59Z");

/**
 * Zones arrive as a JSON array, or - from a multipart form - as one
 * comma-separated string ("" means everywhere).
 */
const zoneList = () =>
    Joi.alternatives().try(
        Joi.array().items(objectId()).max(100),
        Joi.string()
            .allow("")
            .custom((value: string, helpers) => {
                const list = value.split(",").map((s) => s.trim()).filter(Boolean);
                if (list.some((id) => !Types.ObjectId.isValid(id))) return helpers.message({ custom: "zoneIds must be delivery zone ids" });
                if (list.length > 100) return helpers.message({ custom: "At most 100 zones" });
                return list;
            })
    );

const fields = {
    titleAr: arabicText(80),
    subtitle: Joi.string().trim().max(160).allow("", null),
    subtitleAr: arabicText(160),
    linkType: Joi.string().valid(...BANNER_LINKS),
    linkTarget: Joi.string().trim().max(500).allow(""),
    zoneIds: zoneList(),
    startsAt: date(),
    isActive: Joi.boolean(),
    sortOrder: Joi.number().integer().min(-1000).max(1000),
};

export const createBannerSchema = Joi.object({
    title: Joi.string().trim().min(2).max(80).required(),
    ...fields,
    endsAt: date(),
});

/** Images may be the whole update, so no `.min()` here - the service checks. */
export const updateBannerSchema = Joi.object({
    id: objectId().required(),
    title: Joi.string().trim().min(2).max(80),
    ...fields,
    // "" or null removes the end date.
    endsAt: date().allow(null, ""),
});

export const bannerIdSchema = Joi.object({ id: objectId().required() });

export const manageBannersSchema = Joi.object({
    page: Joi.number().integer().min(1).default(DEFAULT_PAGE),
    limit: Joi.number().integer().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
    status: Joi.string().valid(...BANNER_STATUSES),
});

export const publicBannersSchema = Joi.object({ zoneId: objectId() });
