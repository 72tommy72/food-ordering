import Joi from "joi";
import { isValidIdObject } from "../../middlewares/validation.middleware";
import { AddLineInput, CartViewQuery, MAX_LINE_QUANTITY, UpdateLineInput } from "./cart.types";

const objectId = () => Joi.string().custom(isValidIdObject);

const selections = () =>
    Joi.array()
        .items(
            Joi.object({
                groupId: objectId().required(),
                optionIds: Joi.array().items(objectId()).max(30).default([]),
            })
        )
        .max(10);

const note = () => Joi.string().trim().max(200).allow("");

export const cartViewSchema = Joi.object<CartViewQuery>({
    addressId: objectId(),
    zoneId: objectId(),
    fulfillment: Joi.string().valid("delivery", "pickup"),
    scheduledFor: Joi.date().iso(),
}).oxor("addressId", "zoneId");

export const addLineSchema = Joi.object<AddLineInput>({
    productId: objectId().required(),
    quantity: Joi.number().integer().min(1).max(MAX_LINE_QUANTITY).default(1),
    selections: selections().default([]),
    note: note(),
    replaceCart: Joi.boolean().default(false),
    addToGroup: Joi.boolean().default(false),
}).custom((value: AddLineInput, helpers) => (value.replaceCart && value.addToGroup ? helpers.message({ custom: "Send replaceCart or addToGroup, not both" }) : value));

/** `quantity: 0` removes the line. */
export const updateLineSchema = Joi.object<UpdateLineInput & { lineId: string }>({
    lineId: objectId().required(),
    quantity: Joi.number().integer().min(0).max(MAX_LINE_QUANTITY),
    selections: selections(),
    note: note(),
}).min(2);

export const lineIdSchema = Joi.object<{ lineId: string }>({ lineId: objectId().required() });
