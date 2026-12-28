import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import { isValid } from "../../middlewares/validation.middleware";
import { addFavorite, listFavoriteIds, listFavorites, removeFavorite } from "./favorite.controller";
import { favoriteTargetSchema, listFavoritesSchema } from "./favorite.validation";

const router = Router();
router.use(isAuthentcated, isAuthorized("customer"));

/** @route GET /favorites  @desc Hearted restaurants and products, resolved  @access Customer */
router.get("/", isValid(listFavoritesSchema), listFavorites);

/** @route GET /favorites/ids  @desc Just the ids, for drawing hearts  @access Customer */
router.get("/ids", listFavoriteIds);

/** @route PUT /favorites/:kind/:id  @desc Heart (idempotent)  @access Customer */
router.put("/:kind/:id", isValid(favoriteTargetSchema), addFavorite);

/** @route DELETE /favorites/:kind/:id  @desc Un-heart (idempotent)  @access Customer */
router.delete("/:kind/:id", isValid(favoriteTargetSchema), removeFavorite);

export default router;
