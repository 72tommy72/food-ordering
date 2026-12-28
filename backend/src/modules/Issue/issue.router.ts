import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import { isValid } from "../../middlewares/validation.middleware";
import { fileUpload } from "../../utils/multer";
import { getIssue, listIssues, postMessage, rejectIssue, reportIssue, resolveIssue } from "./issue.controller";
import { issueIdSchema, issueMessageSchema, listIssuesSchema, rejectIssueSchema, reportIssueSchema, resolveIssueSchema } from "./issue.validation";

const router = Router();
const customer = [isAuthentcated, isAuthorized("customer")];
const parties = [isAuthentcated, isAuthorized("customer", "vendor", "admin")];
const admin = [isAuthentcated, isAuthorized("admin")];
/** Up to 3 `photos` when the request is multipart; JSON requests pass straight through. */
const photos = fileUpload({ filetype: "image", maxFiles: 3 }).array("photos", 3);

/** @route POST /issues  @desc Report a problem with a delivered or cancelled order (one per order)  @access Customer */
router.post("/", ...customer, photos, isValid(reportIssueSchema), reportIssue);

/** @route GET /issues?status&category&orderId&restaurantId&page&limit  @desc Mine (customer), my restaurants' (vendor), all (admin)  @access Customer, Vendor, Admin */
router.get("/", ...parties, isValid(listIssuesSchema), listIssues);

/** @route GET /issues/:id  @desc The issue and its conversation  @access Customer (own), Vendor (own restaurant), Admin */
router.get("/:id", ...parties, isValid(issueIdSchema), getIssue);

/** @route POST /issues/:id/messages  @access Customer (own), Vendor (own restaurant), Admin */
router.post("/:id/messages", ...parties, photos, isValid(issueMessageSchema), postMessage);

/** @route POST /issues/:id/resolve  @desc Wallet credit, card refund or nothing; charged to the restaurant or the platform  @access Admin */
router.post("/:id/resolve", ...admin, isValid(resolveIssueSchema), resolveIssue);

/** @route POST /issues/:id/reject  @access Admin */
router.post("/:id/reject", ...admin, isValid(rejectIssueSchema), rejectIssue);

export default router;
