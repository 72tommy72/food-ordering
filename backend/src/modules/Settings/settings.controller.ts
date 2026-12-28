import { Request, Response } from "express";
import * as settingsService from "./settings.service";
import { catchError } from "../../utils/catchError";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { actorOf } from "../../common/types/actor";
import { UpdateSettingsInput } from "./settings.types";

export const getSettings = catchError(async (_req: Request, res: Response) => {
    sendSuccess(res, 200, await settingsService.getSettings());
});

export const getPublicStats = catchError(async (_req: Request, res: Response) => {
    sendSuccess(res, 200, await settingsService.getPublicStats());
});

export const getManagedSettings = catchError(async (_req: Request, res: Response) => {
    sendSuccess(res, 200, await settingsService.getManagedSettings());
});

export const updateSettings = catchError(async (req: Request, res: Response) => {
    if (!req.user) throw AppError.unauthorized();
    sendSuccess(res, 200, await settingsService.updateSettings(actorOf(req.user), validatedInput<UpdateSettingsInput>(req)));
});
