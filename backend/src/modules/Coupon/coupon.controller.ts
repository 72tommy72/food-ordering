import { Request, Response } from "express";
import * as couponService from "./coupon.service";
import { catchError } from "../../utils/catchError";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { CreateCouponInput, UpdateCouponInput } from "./coupon.types";
import { recordAudit } from "../Audit/audit.service";
import { actorOf } from "../../common/types/actor";
import { AppError } from "../../common/errors/app-error";

/** Changes are recorded as field names only - never values. */
const audit = async (req: Request, action: string, id: string, fields: string[] = []) => {
    if (!req.user) throw AppError.unauthorized();
    await recordAudit(actorOf(req.user), action, "coupon", id, fields);
};

/**
 * HTTP adapter for the Coupon module: read input, call the service, write the
 * response. No queries, no business rules.
 *
 * Administrators manage every coupon; a restaurant owner manages their own
 * restaurants' coupons - the service scopes each call to the caller.
 *
 * The list keeps the envelope it has always had: `{ success, coupons }` with no
 * `message`, no `count` and no `pagination`. Those absences are the contract.
 */

const actor = (req: Request) => {
    if (!req.user) throw AppError.unauthorized();
    return actorOf(req.user);
};

export const getAllCoupons = catchError(async (req: Request, res: Response) => {
    const coupons = await couponService.listCoupons(actor(req), validatedInput<{ restaurantId?: string }>(req));
    sendSuccess(res, 200, { coupons });
});

export const getCoupon = catchError(async (req: Request, res: Response) => {
    const coupon = await couponService.getCoupon(actor(req), req.params.id);
    sendSuccess(res, 200, { coupon });
});

export const addCoupon = catchError(async (req: Request, res: Response) => {
    const input = validatedInput<CreateCouponInput>(req);
    const coupon = await couponService.createCoupon(actor(req), input);
    await audit(req, "coupon.create", coupon._id, Object.keys(input));
    sendSuccess(res, 201, { message: "Coupon created successfully", coupon });
});

export const updateCoupon = catchError(async (req: Request, res: Response) => {
    const input = validatedInput<UpdateCouponInput & { id: string }>(req);
    const coupon = await couponService.updateCoupon(actor(req), req.params.id, input);
    await audit(req, "coupon.update", coupon._id, Object.keys(input).filter((k) => k !== "id"));
    sendSuccess(res, 200, { message: "Coupon updated successfully", coupon });
});

export const deleteCoupon = catchError(async (req: Request, res: Response) => {
    await couponService.deleteCoupon(actor(req), req.params.id);
    await audit(req, "coupon.delete", req.params.id);
    sendSuccess(res, 200, { message: "Coupon deleted successfully" });
});
