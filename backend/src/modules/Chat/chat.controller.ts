import { Request, Response } from "express";
import * as chatService from "./chat.service";
import { catchError } from "../../utils/catchError";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { actorOf } from "../../common/types/actor";

const actor = (req: Request) => {
    if (!req.user) throw AppError.unauthorized();
    return actorOf(req.user);
};

export const getChat = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await chatService.getChat(actor(req), validatedInput<{ orderId: string }>(req).orderId));
});

export const unreadCount = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await chatService.unreadCount(actor(req), validatedInput<{ orderId: string }>(req).orderId));
});

export const sendMessage = catchError(async (req: Request, res: Response) => {
    const { orderId, body } = validatedInput<{ orderId: string; body: string }>(req);
    sendSuccess(res, 201, await chatService.sendMessage(actor(req), orderId, body));
});
