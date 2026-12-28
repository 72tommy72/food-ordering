import { Request, Response } from "express";
import * as reportService from "./report.service";
import { catchError } from "../../utils/catchError";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { actorOf } from "../../common/types/actor";
import { Granularity } from "./report.fold";

const actor = (req: Request) => {
    if (!req.user) throw AppError.unauthorized();
    return actorOf(req.user);
};

export const dashboard = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await reportService.dashboard(actor(req), validatedInput<reportService.ReportQuery>(req)));
});

export const sales = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await reportService.sales(actor(req), validatedInput<reportService.ReportQuery & { groupBy?: Granularity }>(req)));
});

export const topProducts = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await reportService.bestSellers(actor(req), validatedInput<reportService.ReportQuery & { limit?: number }>(req)));
});

export const restaurants = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await reportService.restaurantLeaderboard(actor(req), validatedInput<reportService.ReportQuery>(req)));
});
