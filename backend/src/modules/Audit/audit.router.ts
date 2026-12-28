import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import { isValid } from "../../middlewares/validation.middleware";
import { getAuditEvents } from "./audit.controller";
import { listAuditSchema } from "./audit.validation";

const router = Router();

/** @route GET /audit  @desc Operator actions, newest first  @access Admin */
router.get("/", isAuthentcated, isAuthorized("admin"), isValid(listAuditSchema), getAuditEvents);

export default router;
