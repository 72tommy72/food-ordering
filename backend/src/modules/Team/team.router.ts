import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import { isValid } from "../../middlewares/validation.middleware";
import { authLimiter, invitationLimiter } from "../../common/middlewares/rate-limiters";
import { acceptInvitation, cancelInvitation, getTeam, inviteOwner, inviteStaff, previewInvitation, removeMember } from "./team.controller";
import { acceptSchema, invitationIdSchema, inviteSchema, memberSchema, previewSchema, teamRestaurantSchema } from "./team.validation";

const router = Router();
/** Administrators, and the restaurant's owner (staff are refused with OWNER_ONLY, in the service). */
const operators = [isAuthentcated, isAuthorized("admin", "vendor")];

/** @route GET /team/invitations/preview?token  @desc What an invitation link is for  @access Public */
router.get("/invitations/preview", authLimiter, isValid(previewSchema), previewInvitation);

/** @route POST /team/invitations/accept  { token, switchAccount? }  @access Signed in, with the invited address */
router.post("/invitations/accept", authLimiter, isAuthentcated, isValid(acceptSchema), acceptInvitation);

/** @route GET /team/restaurants/:restaurantId  @desc Owner, staff, open invitations  @access Admin, owner */
router.get("/restaurants/:restaurantId", ...operators, isValid(teamRestaurantSchema), getTeam);

/** @route POST /team/restaurants/:restaurantId/invitations  { email }  @access Admin, owner */
router.post("/restaurants/:restaurantId/invitations", ...operators, invitationLimiter, isValid(inviteSchema), inviteStaff);

/** @route POST /team/restaurants/:restaurantId/owner-invitation  { email }  @desc Hand the restaurant to its owner  @access Admin */
router.post("/restaurants/:restaurantId/owner-invitation", isAuthentcated, isAuthorized("admin"), invitationLimiter, isValid(inviteSchema), inviteOwner);

/** @route DELETE /team/restaurants/:restaurantId/invitations/:invitationId  @access Admin, owner */
router.delete("/restaurants/:restaurantId/invitations/:invitationId", ...operators, isValid(invitationIdSchema), cancelInvitation);

/** @route DELETE /team/restaurants/:restaurantId/members/:userId  @desc Remove someone, or leave (your own id)  @access Admin, owner, the member */
router.delete("/restaurants/:restaurantId/members/:userId", ...operators, isValid(memberSchema), removeMember);

export default router;
