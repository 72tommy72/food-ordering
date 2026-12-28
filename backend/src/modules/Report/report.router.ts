import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import { isValid } from "../../middlewares/validation.middleware";
import { dashboard, restaurants, sales, topProducts } from "./report.controller";
import { dashboardSchema, leaderboardSchema, salesSchema, topProductsSchema } from "./report.validation";

const router = Router();
const operators = [isAuthentcated, isAuthorized("admin", "vendor")];

/** @route GET /reports/dashboard?from&to&branchId  @access Admin (platform), Vendor (own branches) */
router.get("/dashboard", ...operators, isValid(dashboardSchema), dashboard);

/** @route GET /reports/sales?from&to&branchId&groupBy  @access Admin, Vendor */
router.get("/sales", ...operators, isValid(salesSchema), sales);

/** @route GET /reports/top-products?from&to&branchId&limit  @access Admin, Vendor */
router.get("/top-products", ...operators, isValid(topProductsSchema), topProducts);

/** @route GET /reports/restaurants?from&to  @access Admin */
router.get("/restaurants", isAuthentcated, isAuthorized("admin"), isValid(leaderboardSchema), restaurants);

export default router;
