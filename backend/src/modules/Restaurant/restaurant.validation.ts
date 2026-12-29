import Joi from "joi";
import { arabicText } from "../../common/i18n/arabic";
import { isValidIdObject } from "../../middlewares/validation.middleware";
import { DEFAULT_LIMIT, DEFAULT_PAGE, MAX_LIMIT } from "../../common/http/pagination";
import {
    CUISINES,
    CreateBranchInput,
    CreateRestaurantInput,
    ListRestaurantsQuery,
    OpeningHoursEntry,
    RESTAURANT_SORTS,
    UpdateBranchInput,
    UpdateRestaurantInput,
} from "./restaurant.types";

const objectId = () => Joi.string().custom(isValidIdObject);
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Cuisines arrive as a JSON array, or - from a multipart form, which has no
 * arrays - as one comma-separated string. Both become the same validated array.
 */
const cuisineList = () =>
    Joi.alternatives()
        .try(
            Joi.array().items(Joi.string().valid(...CUISINES)).max(5),
            Joi.string().custom((value: string, helpers) => {
                const list = value.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
                const bad = list.find((c) => !(CUISINES as readonly string[]).includes(c));
                if (bad) return helpers.message({ custom: `"${bad}" is not a cuisine` });
                if (list.length > 5) return helpers.message({ custom: "At most 5 cuisines" });
                return list;
            })
        )
        .messages({ "alternatives.match": `cuisines must be from: ${CUISINES.join(", ")}` });

/** Highlights arrive as a JSON array, or - from a multipart form - as a JSON string of one. */
const highlightList = () =>
    Joi.alternatives()
        .try(
            Joi.array()
                .items(
                    Joi.object({
                        icon: Joi.string().trim().max(40).pattern(/^[a-z0-9_]+$/),
                        title: Joi.string().trim().min(2).max(60).required(),
                        titleAr: arabicText(60),
                        text: Joi.string().trim().max(120).allow(""),
                        textAr: arabicText(120),
                    })
                )
                .max(6),
            Joi.string().custom((value: string, helpers) => {
                try {
                    const parsed = JSON.parse(value);
                    return Array.isArray(parsed) ? parsed : helpers.message({ custom: "highlights must be a list" });
                } catch {
                    return helpers.message({ custom: "highlights must be valid JSON" });
                }
            })
        )
        .messages({ "alternatives.match": "highlights must be a list of up to 6 items of title, text and icon" });

const address = () =>
    Joi.object({
        line1: Joi.string().trim().min(3).max(200).required(),
        area: Joi.string().trim().max(80),
        city: Joi.string().trim().min(2).max(60).required(),
        location: Joi.object({ lat: Joi.number().min(-90).max(90).required(), lng: Joi.number().min(-180).max(180).required() }),
    });

const phone = () =>
    Joi.string().trim().max(30).pattern(/^[+\d][\d\s()-]*$/)
        .messages({ "string.pattern.base": "Phone may contain digits, spaces, (), - and a leading +" });

const openingHours = () =>
    Joi.array()
        .items(
            Joi.object<OpeningHoursEntry>({
                day: Joi.number().integer().min(0).max(6).required(),
                open: Joi.string().pattern(HHMM).required().messages({ "string.pattern.base": "open must be HH:mm" }),
                close: Joi.string().pattern(HHMM).required().messages({ "string.pattern.base": "close must be HH:mm" }),
            })
        )
        .max(21);

export const restaurantIdSchema = Joi.object<{ id: string }>({ id: objectId().required() });
export const branchIdSchema = Joi.object<{ branchId: string }>({ branchId: objectId().required() });

export const listRestaurantsSchema = Joi.object<ListRestaurantsQuery>({
    page: Joi.number().integer().min(1).default(DEFAULT_PAGE),
    limit: Joi.number().integer().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
    cuisine: Joi.string().lowercase().valid(...CUISINES),
    cuisines: Joi.string().custom((value: string, helpers) => {
        const list = [...new Set(value.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean))];
        const bad = list.find((c) => !(CUISINES as readonly string[]).includes(c));
        if (bad) return helpers.message({ custom: `"${bad}" is not a cuisine` });
        if (list.length > 2) return helpers.message({ custom: "At most 2 cuisines: one food type and one kitchen" });
        return list;
    }),
    zoneId: objectId(),
    sort: Joi.string().valid(...RESTAURANT_SORTS).default("newest"),
});

export const manageRestaurantsSchema = Joi.object<ListRestaurantsQuery>({
    page: Joi.number().integer().min(1).default(DEFAULT_PAGE),
    limit: Joi.number().integer().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
    cuisine: Joi.string().lowercase().valid(...CUISINES),
    isActive: Joi.boolean(),
    ownerId: objectId(),
    q: Joi.string().trim().min(2).max(80),
});

export const createRestaurantSchema = Joi.object<CreateRestaurantInput>({
    name: Joi.string().trim().min(2).max(80).required(),
    nameAr: arabicText(80),
    description: Joi.string().trim().max(1000).allow(""),
    descriptionAr: arabicText(1000),
    highlights: highlightList(),
    cuisines: cuisineList().required(),
    ownerId: objectId(),
    isActive: Joi.boolean(),
    commissionRate: Joi.number().min(0).max(0.5).precision(4).allow(null),
});

/** Images may be the whole update, so no `.min()` here - the service checks. */
export const updateRestaurantSchema = Joi.object<UpdateRestaurantInput & { id: string }>({
    id: objectId().required(),
    name: Joi.string().trim().min(2).max(80),
    nameAr: arabicText(80),
    description: Joi.string().trim().max(1000).allow(""),
    descriptionAr: arabicText(1000),
    highlights: highlightList(),
    cuisines: cuisineList(),
    // `null` (or an empty string from a form) removes the owner.
    ownerId: objectId().allow(null, ""),
    isActive: Joi.boolean(),
    // Administrators only; `null` (or "" from a form) returns to the platform default.
    commissionRate: Joi.number().min(0).max(0.5).precision(4).allow(null, ""),
});

export const createBranchSchema = Joi.object<CreateBranchInput & { id: string }>({
    id: objectId().required(),
    name: Joi.string().trim().min(2).max(80).required(),
    nameAr: arabicText(80),
    address: address().required(),
    phone: phone().required(),
    openingHours: openingHours(),
    isAcceptingOrders: Joi.boolean(),
    offersPickup: Joi.boolean(),
    preparationMinutes: Joi.number().integer().min(5).max(180),
    servesZones: Joi.array().items(objectId()).max(100),
});

export const updateBranchSchema = Joi.object<UpdateBranchInput & { branchId: string }>({
    branchId: objectId().required(),
    name: Joi.string().trim().min(2).max(80),
    nameAr: arabicText(80),
    address: address(),
    phone: phone(),
    isAcceptingOrders: Joi.boolean(),
    offersPickup: Joi.boolean(),
    preparationMinutes: Joi.number().integer().min(5).max(180),
    servesZones: Joi.array().items(objectId()).max(100),
}).min(2);

export const branchHoursSchema = Joi.object<{ branchId: string; openingHours: OpeningHoursEntry[] }>({
    branchId: objectId().required(),
    openingHours: openingHours().required(),
});
