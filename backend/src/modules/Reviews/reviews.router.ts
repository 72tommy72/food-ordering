import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import { isValid } from "../../middlewares/validation.middleware";
import {
    getReviews,
    addReviews,
    updateReviews,
    deleteReviews,
    listManagedReviews,
    setReviewVisibility,
} from "./reviews.controller";
import {
    addReviewSchema,
    manageReviewsSchema,
    reviewVisibilitySchema,
    productIdParamSchema,
    reviewIdSchema,
    updateReviewSchema,
} from "./reviews.validation";

const router = Router();

/**
 * The parameter used to be called `:id` on all four routes even though it meant
 * a product id on two of them and a review id on the other two. It is now named
 * for what it actually is.
 */

/** @route GET /reviews/product/:productId  @desc Reviews of one product  @access Public */
router.get("/product/:productId", isValid(productIdParamSchema), getReviews);

/** @route POST /reviews/product/:productId  @desc Review a product  @access Customer */
router.post("/product/:productId", isAuthentcated, isAuthorized("customer"), isValid(addReviewSchema), addReviews);

/** @route GET /reviews/manage  @desc Reviews for moderation  @access Admin (all), Vendor (own products) */
router.get("/manage", isAuthentcated, isAuthorized("admin", "vendor"), isValid(manageReviewsSchema), listManagedReviews);

/** @route PATCH /reviews/:id/visibility  @desc Hide or restore a review  @access Admin */
router.patch("/:id/visibility", isAuthentcated, isAuthorized("admin"), isValid(reviewVisibilitySchema), setReviewVisibility);

/** @route PATCH /reviews/:id  @desc Update your own review  @access Private */
router.patch("/:id", isAuthentcated, isValid(updateReviewSchema), updateReviews);

/** @route DELETE /reviews/:id  @desc Delete your own review  @access Private */
router.delete("/:id", isAuthentcated, isValid(reviewIdSchema), deleteReviews);

export default router;
