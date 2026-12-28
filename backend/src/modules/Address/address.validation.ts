import Joi from "joi";
import { isValidIdObject } from "../../middlewares/validation.middleware";
import { ADDRESS_LABELS, AddressInput, AddressUpdateInput } from "./address.types";

const objectId = () => Joi.string().custom(isValidIdObject);

const fields = {
    label: Joi.string().lowercase().valid(...ADDRESS_LABELS),
    title: Joi.string().trim().max(40).allow(""),
    line1: Joi.string().trim().min(3).max(200),
    building: Joi.string().trim().max(40).allow(""),
    floor: Joi.string().trim().max(20).allow(""),
    apartment: Joi.string().trim().max(20).allow(""),
    area: Joi.string().trim().max(80).allow(""),
    city: Joi.string().trim().min(2).max(60),
    zoneId: objectId(),
    phone: Joi.string()
        .trim()
        .max(30)
        .pattern(/^[+\d][\d\s()-]*$/)
        .allow("")
        .messages({ "string.pattern.base": "Phone may contain digits, spaces, (), - and a leading +" }),
    notes: Joi.string().trim().max(300).allow(""),
    location: Joi.object({
        lat: Joi.number().min(-90).max(90).required(),
        lng: Joi.number().min(-180).max(180).required(),
    }),
    isDefault: Joi.boolean(),
};

export const addressIdSchema = Joi.object<{ id: string }>({ id: objectId().required() });

export const createAddressSchema = Joi.object<AddressInput>({
    ...fields,
    label: fields.label.default("home"),
    line1: fields.line1.required(),
    city: fields.city.required(),
}).or("zoneId", "location").messages({ "object.missing": "Send zoneId, or a location inside a delivery zone" });

export const updateAddressSchema = Joi.object<AddressUpdateInput & { id: string }>({
    id: objectId().required(),
    ...fields,
    // `false` would leave the book without a default; choose another address instead.
    isDefault: Joi.boolean().valid(true),
}).min(2);
