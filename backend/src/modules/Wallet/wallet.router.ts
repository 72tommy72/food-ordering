import { Router } from "express";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import { isValid } from "../../middlewares/validation.middleware";
import { adjustWallet, myEntries, myReferrals, mySummary, myWallet, redeemPoints, userWallet } from "./wallet.controller";
import { adjustWalletSchema, redeemPointsSchema, userWalletSchema, walletEntriesSchema } from "./wallet.validation";

const router = Router();
const customer = [isAuthentcated, isAuthorized("customer")];
const admin = [isAuthentcated, isAuthorized("admin")];

/** @route GET /wallet  @desc Balance, points, invitation code and the loyalty/referral rules  @access Customer */
router.get("/", ...customer, myWallet);

/** @route GET /wallet/summary  @desc Lifetime savings and the loyalty tier  @access Customer */
router.get("/summary", ...customer, mySummary);

/** @route GET /wallet/referrals  @desc Friends who joined with my code, rewards earned, milestone progress  @access Customer */
router.get("/referrals", ...customer, myReferrals);

/** @route GET /wallet/entries?asset&page&limit  @desc Every credit and debit, newest first  @access Customer */
router.get("/entries", ...customer, isValid(walletEntriesSchema), myEntries);

/** @route POST /wallet/points/redeem  @desc Turn points into wallet money  @access Customer */
router.post("/points/redeem", ...customer, isValid(redeemPointsSchema), redeemPoints);

/** @route GET /wallet/users/:id  @desc A customer's balance and entries  @access Admin */
router.get("/users/:id", ...admin, isValid(userWalletSchema), userWallet);

/** @route POST /wallet/users/:id/adjust  @desc Credit or debit a wallet (audited)  @access Admin */
router.post("/users/:id/adjust", ...admin, isValid(adjustWalletSchema), adjustWallet);

export default router;
