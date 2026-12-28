import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import { isValid } from "../../middlewares/validation.middleware";
import { createZone, deleteZone, getQuote, listActiveZones, listZones, locateZone, updateZone } from "./delivery.controller";
import { createZoneSchema, listZonesSchema, locateZoneSchema, manageZonesSchema, quoteSchema, updateZoneSchema, zoneIdSchema } from "./delivery.validation";

const router = Router();
const adminOnly = [isAuthentcated, isAuthorized("admin")];

/** @route GET /delivery/zones  @desc Active zones, for address and checkout pickers  @access Public */
router.get("/zones", isValid(listZonesSchema), listActiveZones);

/** @route GET /delivery/zones/manage  @desc Every zone, paged  @access Admin */
router.get("/zones/manage", ...adminOnly, isValid(manageZonesSchema), listZones);

/** @route GET /delivery/zones/locate?lat&lng  @desc The zone a map pin falls in  @access Public */
router.get("/zones/locate", isValid(locateZoneSchema), locateZone);

/** @route GET /delivery/quote?branchId&zoneId  @access Public */
router.get("/quote", isValid(quoteSchema), getQuote);

/** @route POST /delivery/zones  @access Admin */
router.post("/zones", ...adminOnly, isValid(createZoneSchema), createZone);

/** @route PATCH /delivery/zones/:id  @access Admin */
router.patch("/zones/:id", ...adminOnly, isValid(updateZoneSchema), updateZone);

/** @route DELETE /delivery/zones/:id  @access Admin */
router.delete("/zones/:id", ...adminOnly, isValid(zoneIdSchema), deleteZone);

export default router;
