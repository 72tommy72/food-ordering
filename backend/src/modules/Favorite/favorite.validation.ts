import Joi from "joi";
import { isValidIdObject } from "../../middlewares/validation.middleware";
import { FAVORITE_KINDS } from "./favorite.model";

export const favoriteTargetSchema = Joi.object<{ kind: string; id: string }>({
    kind: Joi.string().valid(...FAVORITE_KINDS).required(),
    id: Joi.string().custom(isValidIdObject).required(),
});

export const listFavoritesSchema = Joi.object<{ kind?: string }>({
    kind: Joi.string().valid(...FAVORITE_KINDS),
});
