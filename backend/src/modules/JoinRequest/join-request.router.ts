import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import { isValid } from "../../middlewares/validation.middleware";
import { accountRecoveryLimiter } from "../../common/middlewares/rate-limiters";
import { approveJoinRequest, getJoinRequest, listJoinRequests, rejectJoinRequest, submitJoinRequest } from "./join-request.controller";
import { approveJoinRequestSchema, joinRequestIdSchema, listJoinRequestsSchema, rejectJoinRequestSchema, submitJoinRequestSchema } from "./join-request.validation";

const router = Router();
const admin = [isAuthentcated, isAuthorized("admin")];

/** @route POST /join-requests  @desc A restaurant asks to join the platform  @access Public (5 an hour per client) */
router.post("/", accountRecoveryLimiter, isValid(submitJoinRequestSchema), submitJoinRequest);

/** @route GET /join-requests?status&q&page&limit  @access Admin */
router.get("/", ...admin, isValid(listJoinRequestsSchema), listJoinRequests);

/** @route GET /join-requests/:id  @access Admin */
router.get("/:id", ...admin, isValid(joinRequestIdSchema), getJoinRequest);

/** @route POST /join-requests/:id/approve  @desc Creates the restaurant (unlisted) and invites its owner  @access Admin */
router.post("/:id/approve", ...admin, isValid(approveJoinRequestSchema), approveJoinRequest);

/** @route POST /join-requests/:id/reject  { reason }  @access Admin */
router.post("/:id/reject", ...admin, isValid(rejectJoinRequestSchema), rejectJoinRequest);

export default router;
