import Joi from "joi";
import { isValidIdObject } from "../../middlewares/validation.middleware";
import { CreateCouponInput, UpdateCouponInput } from "./coupon.types";

/* Field rules live here once and are reused by create and update, so the two can
 * never drift apart. */
const code = () => Joi.string().trim().min(3).max(32).uppercase();
const discountType = () => Joi.string().valid("fixed", "percentage");
const minAmount = () => Joi.number().min(0);
const maxUses = () => Joi.number().integer().min(1).allow(null);
const maxUsesPerUser = () => Joi.number().integer().min(1);
const objectId = () => Joi.string().custom(isValidIdObject);

/**
 * Note what is absent from both schemas: `usedCount` and `usage`. They are
 * written by redemption alone and there is deliberately no path from a request
 * body to either, so `stripUnknown` drops them before a handler ever sees them.
 */
export const addCouponSchema = Joi.object<CreateCouponInput>({
    code: code().required(),
    discountType: discountType().required(),
    discountValue: Joi.number().positive().required()
        .when("discountType", { is: "percentage", then: Joi.number().max(100) }),
    minAmount: minAmount().default(0),
    // Required, and required to be in the future: a coupon created already
    // expired is a mistake, not a valid state.
    expiresAt: Joi.date().greater("now").required(),
    maxUses: maxUses().default(null),
    maxUsesPerUser: maxUsesPerUser().default(1),
    restaurantId: objectId(),
});

/**
 * `.min(2)` means the id plus at least one field to change, so an empty PATCH is
 * rejected with 422 - the behaviour the baseline recorded.
 *
 * `expiresAt` is NOT constrained to the future here, unlike create: editing a
 * live coupon to end it in the past is a legitimate way to retire one.
 */
export const updateCouponSchema = Joi.object<UpdateCouponInput & { id: string }>({
    id: objectId().required(),
    code: code(),
    discountType: discountType(),
    // Same cap as creation. It only bites when the request states the type as
    // well; when only the value is sent, the stored type decides and the service
    // applies the rule - see `updateCoupon`.
    discountValue: Joi.number().positive()
        .when("discountType", { is: "percentage", then: Joi.number().max(100) }),
    minAmount: minAmount(),
    expiresAt: Joi.date(),
    isActive: Joi.boolean(),
    maxUses: maxUses(),
    maxUsesPerUser: maxUsesPerUser(),
    // `null` makes the coupon platform-wide again.
    restaurantId: objectId().allow(null),
}).min(2);

export const listCouponsSchema = Joi.object<{ restaurantId?: string }>({
    restaurantId: objectId(),
});

export const couponIdSchema = Joi.object<{ id: string }>({
    id: objectId().required(),
});

/**
 * Used by the Cart router, not by this module's own routes: applying a coupon to
 * a basket is a Cart operation that happens to take a coupon code. It lives here
 * because the rules for what a code looks like belong with the coupon.
 *
 * Deliberately NOT `.uppercase()` - the lookup normalises case itself, and
 * rewriting the caller's input would change what a client sent.
 */
export const applyCouponSchema = Joi.object<{ code: string }>({
    code: Joi.string().trim().min(3).max(32).required(),
});
