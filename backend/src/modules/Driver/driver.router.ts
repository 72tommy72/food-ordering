import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import { isValid } from "../../middlewares/validation.middleware";
import { getMyDriverProfile, listDrivers, setDriverActive, updateMyDriverProfile, updateMyLocation } from "./driver.controller";
import { listDriversSchema, locationSchema, setDriverActiveSchema, updateMyProfileSchema } from "./driver.validation";

const router = Router();

/** Who may do what here, stated once. */
const driverOnly = [isAuthentcated, isAuthorized("driver")];
/** Anyone who assigns drivers to orders needs to see the rota. */
const dispatch = [isAuthentcated, isAuthorized("admin", "vendor")];
const adminOnly = [isAuthentcated, isAuthorized("admin")];

/** @route GET /driver/me  @desc The driver's own profile and shift  @access Driver */
router.get("/me", ...driverOnly, getMyDriverProfile);

/** @route PATCH /driver/me  @desc Go on/off shift, set vehicle  @access Driver */
router.patch("/me", ...driverOnly, isValid(updateMyProfileSchema), updateMyDriverProfile);

/** @route PUT /driver/me/location  @desc Where I am now (every few seconds while on shift)  @access Driver */
router.put("/me/location", ...driverOnly, isValid(locationSchema), updateMyLocation);

/** @route GET /driver  @desc The rota, on-shift first  @access Admin, Vendor */
router.get("/", ...dispatch, isValid(listDriversSchema), listDrivers);

/** @route PATCH /driver/:id/active  @desc Activate / deactivate a driver  @access Admin */
router.patch("/:id/active", ...adminOnly, isValid(setDriverActiveSchema), setDriverActive);

export default router;
