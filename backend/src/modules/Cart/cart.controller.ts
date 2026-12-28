import { Request, Response } from "express";
import * as cartService from "./cart.service";
import { catchError } from "../../utils/catchError";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { AddLineInput, CartViewQuery, UpdateLineInput } from "./cart.types";

/**
 * A basket is addressed by its owner, never by an id - the caller's identity
 * is the only key, so there is no way to name someone else's basket.
 */
const userIdOf = (req: Request): string => {
    if (!req.user) throw AppError.unauthorized();
    return String(req.user._id);
};

export const getCart = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await cartService.getCart(userIdOf(req), validatedInput<CartViewQuery>(req)));
});

export const addLine = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await cartService.addLine(userIdOf(req), validatedInput<AddLineInput>(req)));
});

export const updateLine = catchError(async (req: Request, res: Response) => {
    const { lineId, ...input } = validatedInput<UpdateLineInput & { lineId: string }>(req);
    sendSuccess(res, 200, await cartService.updateLine(userIdOf(req), lineId, input));
});

export const removeLine = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await cartService.removeLine(userIdOf(req), validatedInput<{ lineId: string }>(req).lineId));
});

export const clearCart = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await cartService.clearCart(userIdOf(req)));
});

export const applyCoupon = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await cartService.applyCoupon(userIdOf(req), validatedInput<{ code: string }>(req).code));
});

export const removeCoupon = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await cartService.removeCoupon(userIdOf(req)));
});
