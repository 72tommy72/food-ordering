import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import { isValid } from "../../middlewares/validation.middleware";
import { getManagedSettings, getSettings, getPublicStats, updateSettings } from "./settings.controller";
import { updateSettingsSchema } from "./settings.validation";

const router = Router();

/** @route GET /settings  @desc Currency, ordering switch, timezone  @access Public */
router.get("/", getSettings);

/** @route GET /settings/stats  @desc Real platform figures for the sign-in panel (kitchens, courier run, diner rating)  @access Public */
router.get("/stats", getPublicStats);

/** @route GET /settings/manage  @desc Everything, including the commission rate  @access Admin */
router.get("/manage", isAuthentcated, isAuthorized("admin"), getManagedSettings);

/** @route PATCH /settings  @access Admin */
router.patch("/", isAuthentcated, isAuthorized("admin"), isValid(updateSettingsSchema), updateSettings);

export default router;
