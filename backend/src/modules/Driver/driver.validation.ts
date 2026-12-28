import Joi from "joi";
import { isValidIdObject } from "../../middlewares/validation.middleware";
import { DEFAULT_LIMIT, DEFAULT_PAGE, MAX_LIMIT } from "../../common/http/pagination";
import { VEHICLES } from "./driver.model";
import { ListDriversQuery, SetDriverActiveInput, UpdateMyProfileInput } from "./driver.types";

export const updateMyProfileSchema = Joi.object<UpdateMyProfileInput>({
    onShift: Joi.boolean(),
    vehicle: Joi.string().valid(...VEHICLES),
}).min(1);

/** One position fix from the driver's phone. */
export const locationSchema = Joi.object({
    lat: Joi.number().min(-90).max(90).required(),
    lng: Joi.number().min(-180).max(180).required(),
    heading: Joi.number().min(0).max(360),
    speed: Joi.number().min(0).max(100),
    accuracy: Joi.number().min(0).max(10_000),
});

export const listDriversSchema = Joi.object<ListDriversQuery>({
    page: Joi.number().integer().min(1).default(DEFAULT_PAGE),
    limit: Joi.number().integer().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
    onShift: Joi.boolean(),
    isActive: Joi.boolean(),
});

export const setDriverActiveSchema = Joi.object<SetDriverActiveInput>({
    id: Joi.string().custom(isValidIdObject).required(),
    isActive: Joi.boolean().required(),
});
