import Joi from "joi";
import { isValidIdObject } from "../../middlewares/validation.middleware";
import { DEFAULT_LIMIT, DEFAULT_PAGE, MAX_LIMIT } from "../../common/http/pagination";

/** Nothing on this platform predates 2000; the floor also keeps every date a 4-digit year. */
const date = () => Joi.date().iso().min("2000-01-01T00:00:00Z").max("9999-12-31T23:59:59Z");
const id = () => Joi.string().custom(isValidIdObject).required();

export const summarySchema = Joi.object({ from: date(), to: date() });

export const balancesSchema = Joi.object({ status: Joi.string().valid("payable", "receivable", "settled") });

const statement = {
    from: date(),
    to: date(),
    page: Joi.number().integer().min(1).default(DEFAULT_PAGE),
    limit: Joi.number().integer().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
};

export const myStatementSchema = Joi.object(statement);
export const statementSchema = Joi.object({ ...statement, id: id() });

export const movementSchema = Joi.object({
    id: id(),
    amount: Joi.number().positive().precision(2).max(10_000_000).required(),
    reference: Joi.string().trim().max(100).allow(""),
    note: Joi.string().trim().max(300).allow(""),
});
