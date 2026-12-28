import { Request, Response } from "express";
import * as notificationService from "./notification.service";
import { catchError } from "../../utils/catchError";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { PaginationParams } from "../../common/http/pagination";
import type { DevicePlatform } from "./device.model";
import { sha256Hex } from "../../common/security/hash";

const userIdOf = (req: Request): string => {
    if (!req.user) throw AppError.unauthorized();
    return String(req.user._id);
};

export const listNotifications = catchError(async (req: Request, res: Response) => {
    const accountLang = req.user?.language === "ar" ? "ar" : "en";
    sendSuccess(res, 200, await notificationService.listNotifications(userIdOf(req), validatedInput<PaginationParams & { unreadOnly?: boolean; lang?: "ar" | "en" }>(req), accountLang));
});

export const unreadCount = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await notificationService.unreadCount(userIdOf(req)));
});

export const markRead = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await notificationService.markRead(userIdOf(req), validatedInput<{ id: string }>(req).id));
});

export const markAllRead = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await notificationService.markAllRead(userIdOf(req)));
});

export const registerDevice = catchError(async (req: Request, res: Response) => {
    const { token, platform } = validatedInput<{ token: string; platform: DevicePlatform }>(req);
    sendSuccess(res, 201, await notificationService.registerDevice(userIdOf(req), token, platform, req.authToken ? sha256Hex(req.authToken) : undefined));
});

export const removeDevice = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await notificationService.removeDevice(userIdOf(req), validatedInput<{ token: string }>(req).token));
});
