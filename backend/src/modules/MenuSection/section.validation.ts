import Joi from "joi";
import { isValidIdObject } from "../../middlewares/validation.middleware";

const objectId = () => Joi.string().custom(isValidIdObject);
const name = () => Joi.string().trim().min(1).max(60);
const nameAr = () => Joi.string().trim().max(60).allow("", null);

export const restaurantSectionsSchema = Joi.object({ id: objectId().required() });

export const createSectionSchema = Joi.object({
    id: objectId().required(),
    name: name().required(),
    nameAr: nameAr(),
    sortOrder: Joi.number().integer().min(0).max(1000),
    isActive: Joi.boolean(),
});

export const updateSectionSchema = Joi.object({
    sectionId: objectId().required(),
    name: name(),
    nameAr: nameAr(),
    sortOrder: Joi.number().integer().min(0).max(1000),
    isActive: Joi.boolean(),
}).or("name", "nameAr", "sortOrder", "isActive");

export const sectionIdSchema = Joi.object({ sectionId: objectId().required() });

export const reorderSectionsSchema = Joi.object({
    id: objectId().required(),
    sectionIds: Joi.array().items(objectId()).min(1).max(50).unique().required(),
});
