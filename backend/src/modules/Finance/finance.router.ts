import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import { isValid } from "../../middlewares/validation.middleware";
import * as finance from "./finance.controller";
import { balancesSchema, movementSchema, myStatementSchema, statementSchema, summarySchema } from "./finance.validation";

const router = Router();
const admin = [isAuthentcated, isAuthorized("admin")];

/** @route GET /finance/summary?from&to  @desc Commission, earnings and what is outstanding  @access Admin */
router.get("/summary", ...admin, isValid(summarySchema), finance.summary);

/** @route POST /finance/reconcile  @desc Book any delivered order missing from the ledger  @access Admin */
router.post("/reconcile", ...admin, finance.reconcile);

/** @route GET /finance/restaurants?status  @access Admin (all), Vendor (own restaurants) */
router.get("/restaurants", isAuthentcated, isAuthorized("admin", "vendor"), isValid(balancesSchema), finance.restaurantBalances);

/** @route GET /finance/restaurants/:id?from&to&page&limit  @access Admin, Vendor (own) */
router.get("/restaurants/:id", isAuthentcated, isAuthorized("admin", "vendor"), isValid(statementSchema), finance.restaurantStatement);

/** @route POST /finance/restaurants/:id/payouts  @access Admin */
router.post("/restaurants/:id/payouts", ...admin, isValid(movementSchema), finance.restaurantPayout);

/** @route POST /finance/restaurants/:id/collections  @access Admin */
router.post("/restaurants/:id/collections", ...admin, isValid(movementSchema), finance.restaurantCollection);

/** @route GET /finance/drivers?status  @access Admin */
router.get("/drivers", ...admin, isValid(balancesSchema), finance.driverBalances);

/** @route GET /finance/drivers/me?from&to&page&limit  @access Driver */
router.get("/drivers/me", isAuthentcated, isAuthorized("driver"), isValid(myStatementSchema), finance.myDriverStatement);

/** @route GET /finance/drivers/:id?from&to&page&limit  @access Admin */
router.get("/drivers/:id", ...admin, isValid(statementSchema), finance.driverStatement);

/** @route POST /finance/drivers/:id/collections  @desc Cash a driver handed in  @access Admin */
router.post("/drivers/:id/collections", ...admin, isValid(movementSchema), finance.driverCollection);

/** @route POST /finance/drivers/:id/payouts  @access Admin */
router.post("/drivers/:id/payouts", ...admin, isValid(movementSchema), finance.driverPayout);

export default router;
