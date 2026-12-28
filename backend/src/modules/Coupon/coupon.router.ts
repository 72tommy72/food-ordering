import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import { addCoupon, deleteCoupon, getAllCoupons, getCoupon, updateCoupon } from "./coupon.controller";
import { isValid } from "../../middlewares/validation.middleware";
import { addCouponSchema, couponIdSchema, listCouponsSchema, updateCouponSchema } from "./coupon.validation";

const router = Router();
/** Administrators (every coupon) and restaurant owners (their restaurants' coupons, scoped in the service). */
const managers = [isAuthentcated, isAuthorized("admin", "vendor")];

/** @route GET /coupon?restaurantId  @access Admin, restaurant owner */
router.get("/", ...managers, isValid(listCouponsSchema), getAllCoupons);

/** @route GET /coupon/:id  @access Admin, restaurant owner */
router.get("/:id", ...managers, isValid(couponIdSchema), getCoupon);

/** @route POST /coupon  @access Admin, restaurant owner (restaurantId required) */
router.post("/", ...managers, isValid(addCouponSchema), addCoupon);

/** @route PATCH /coupon/:id  @access Admin, restaurant owner */
router.patch("/:id", ...managers, isValid(updateCouponSchema), updateCoupon);

/** @route DELETE /coupon/:id  @access Admin, restaurant owner */
router.delete("/:id", ...managers, isValid(couponIdSchema), deleteCoupon);

export default router;
