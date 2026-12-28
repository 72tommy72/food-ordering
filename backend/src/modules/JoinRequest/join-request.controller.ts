import { Request, Response } from "express";
import * as service from "./join-request.service";
import { JoinRequestStatus } from "./join-request.model";
import { catchError } from "../../utils/catchError";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { actorOf } from "../../common/types/actor";
import { PaginationParams } from "../../common/http/pagination";

const actor = (req: Request) => {
    if (!req.user) throw AppError.unauthorized();
    return actorOf(req.user);
};

export const submitJoinRequest = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 201, await service.submitJoinRequest(validatedInput<service.SubmitJoinRequestInput>(req)));
});

export const listJoinRequests = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await service.listJoinRequests(validatedInput<PaginationParams & { status?: JoinRequestStatus; q?: string }>(req)));
});

export const getJoinRequest = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await service.getJoinRequest(validatedInput<{ id: string }>(req).id));
});

export const approveJoinRequest = catchError(async (req: Request, res: Response) => {
    const { id, ...input } = validatedInput<{ id: string } & service.ApproveJoinRequestInput>(req);
    sendSuccess(res, 200, await service.approveJoinRequest(actor(req), id, input));
});

export const rejectJoinRequest = catchError(async (req: Request, res: Response) => {
    const { id, reason } = validatedInput<{ id: string; reason: string }>(req);
    sendSuccess(res, 200, await service.rejectJoinRequest(actor(req), id, reason));
});
