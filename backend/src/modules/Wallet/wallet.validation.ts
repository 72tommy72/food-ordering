import Joi from "joi";
import { isValidIdObject } from "../../middlewares/validation.middleware";
import { DEFAULT_LIMIT, DEFAULT_PAGE, MAX_LIMIT } from "../../common/http/pagination";
import { WALLET_ASSETS } from "./wallet.model";

const objectId = () => Joi.string().custom(isValidIdObject);
const paging = {
    page: Joi.number().integer().min(1).default(DEFAULT_PAGE),
    limit: Joi.number().integer().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
};

export const walletEntriesSchema = Joi.object({ ...paging, asset: Joi.string().valid(...WALLET_ASSETS) });

export const redeemPointsSchema = Joi.object({ points: Joi.number().integer().min(1).max(10_000_000).required() });

export const userWalletSchema = Joi.object({ id: objectId().required(), ...paging });

export const adjustWalletSchema = Joi.object({
    id: objectId().required(),
    asset: Joi.string().valid(...WALLET_ASSETS).default("money"),
    /** Signed: a credit is positive, a debit negative. */
    amount: Joi.number().min(-1_000_000).max(1_000_000).precision(2).invalid(0).required().messages({ "any.invalid": "amount cannot be 0" }),
    note: Joi.string().trim().min(3).max(300).required(),
});
