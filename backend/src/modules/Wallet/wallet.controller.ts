import { Request, Response } from "express";
import * as walletService from "./wallet.service";
import { WalletAsset } from "./wallet.model";
import { catchError } from "../../utils/catchError";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { actorOf } from "../../common/types/actor";
import { PaginationParams } from "../../common/http/pagination";

const userIdOf = (req: Request): string => {
    if (!req.user) throw AppError.unauthorized();
    return String(req.user._id);
};

export const myWallet = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await walletService.myWallet(userIdOf(req)));
});

export const mySummary = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await walletService.summary(userIdOf(req)));
});

export const myReferrals = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await walletService.referrals(userIdOf(req)));
});

export const myEntries = catchError(async (req: Request, res: Response) => {
    const { asset, ...params } = validatedInput<PaginationParams & { asset?: WalletAsset }>(req);
    sendSuccess(res, 200, await walletService.entries(userIdOf(req), asset, params));
});

export const redeemPoints = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await walletService.redeemPoints(userIdOf(req), validatedInput<{ points: number }>(req).points));
});

export const userWallet = catchError(async (req: Request, res: Response) => {
    const { id, ...params } = validatedInput<PaginationParams & { id: string }>(req);
    sendSuccess(res, 200, await walletService.userWallet(id, params));
});

export const adjustWallet = catchError(async (req: Request, res: Response) => {
    const { id, ...input } = validatedInput<{ id: string; asset: WalletAsset; amount: number; note: string }>(req);
    sendSuccess(res, 200, await walletService.adjust(actorOf(req.user!), id, input));
});
