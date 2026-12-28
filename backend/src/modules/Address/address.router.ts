import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import { isValid } from "../../middlewares/validation.middleware";
import {
    createAddress,
    deleteAddress,
    getAddress,
    listAddresses,
    setDefaultAddress,
    updateAddress,
} from "./address.controller";
import { addressIdSchema, createAddressSchema, updateAddressSchema } from "./address.validation";

const router = Router();
router.use(isAuthentcated, isAuthorized("customer"));

/** @route GET /addresses  @access Customer */
router.get("/", listAddresses);

/** @route POST /addresses  @access Customer */
router.post("/", isValid(createAddressSchema), createAddress);

/** @route GET /addresses/:id  @access Customer (own) */
router.get("/:id", isValid(addressIdSchema), getAddress);

/** @route PATCH /addresses/:id  @access Customer (own) */
router.patch("/:id", isValid(updateAddressSchema), updateAddress);

/** @route PUT /addresses/:id/default  @access Customer (own) */
router.put("/:id/default", isValid(addressIdSchema), setDefaultAddress);

/** @route DELETE /addresses/:id  @access Customer (own) */
router.delete("/:id", isValid(addressIdSchema), deleteAddress);

export default router;
