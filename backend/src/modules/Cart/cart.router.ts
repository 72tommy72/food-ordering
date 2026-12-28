import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import { isValid } from "../../middlewares/validation.middleware";
import { addLine, applyCoupon, clearCart, getCart, removeCoupon, removeLine, updateLine } from "./cart.controller";
import { addLineSchema, cartViewSchema, lineIdSchema, updateLineSchema } from "./cart.validation";
import { applyCouponSchema } from "../Coupon/coupon.validation";

const router = Router();
router.use(isAuthentcated, isAuthorized("customer"));

/** @route GET /cart?addressId|zoneId  @desc The basket priced now, with blockers  @access Customer */
router.get("/", isValid(cartViewSchema), getCart);

/** @route POST /cart/items  @desc Add a product with its picks  @access Customer */
router.post("/items", isValid(addLineSchema), addLine);

/** @route PATCH /cart/items/:lineId  @desc Quantity (0 removes), picks, note  @access Customer */
router.patch("/items/:lineId", isValid(updateLineSchema), updateLine);

/** @route DELETE /cart/items/:lineId  @access Customer */
router.delete("/items/:lineId", isValid(lineIdSchema), removeLine);

/** @route DELETE /cart  @desc Empty the basket  @access Customer */
router.delete("/", clearCart);

/** @route POST /cart/coupon  @access Customer */
router.post("/coupon", isValid(applyCouponSchema), applyCoupon);

/** @route DELETE /cart/coupon  @access Customer */
router.delete("/coupon", removeCoupon);

export default router;
