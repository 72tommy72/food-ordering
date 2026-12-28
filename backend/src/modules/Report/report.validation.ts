import Joi from "joi";
import { isValidIdObject } from "../../middlewares/validation.middleware";

/** Nothing on this platform predates 2000; the floor also keeps every date a 4-digit year. */
const date = () => Joi.date().iso().min("2000-01-01T00:00:00Z").max("9999-12-31T23:59:59Z");

const base = {
    from: date(),
    to: date(),
    branchId: Joi.string().custom(isValidIdObject),
};

export const dashboardSchema = Joi.object(base);
export const salesSchema = Joi.object({ ...base, groupBy: Joi.string().valid("day", "week", "month").default("day") });
export const topProductsSchema = Joi.object({ ...base, limit: Joi.number().integer().min(1).max(50).default(10) });
export const leaderboardSchema = Joi.object({ from: base.from, to: base.to });
