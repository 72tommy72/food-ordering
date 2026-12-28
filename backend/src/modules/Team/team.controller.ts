import { Request, Response } from "express";
import * as teamService from "./team.service";
import { catchError } from "../../utils/catchError";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { actorOf } from "../../common/types/actor";

const actor = (req: Request) => {
    if (!req.user) throw AppError.unauthorized();
    return actorOf(req.user);
};

export const getTeam = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await teamService.getTeam(actor(req), validatedInput<{ restaurantId: string }>(req).restaurantId));
});

export const inviteStaff = catchError(async (req: Request, res: Response) => {
    const { restaurantId, email } = validatedInput<{ restaurantId: string; email: string }>(req);
    sendSuccess(res, 201, await teamService.inviteStaff(actor(req), restaurantId, email));
});

export const inviteOwner = catchError(async (req: Request, res: Response) => {
    const { restaurantId, email } = validatedInput<{ restaurantId: string; email: string }>(req);
    sendSuccess(res, 201, await teamService.sendOwnerInvitation(actor(req), restaurantId, email));
});

export const cancelInvitation = catchError(async (req: Request, res: Response) => {
    const { restaurantId, invitationId } = validatedInput<{ restaurantId: string; invitationId: string }>(req);
    sendSuccess(res, 200, await teamService.cancelInvitation(actor(req), restaurantId, invitationId));
});

export const removeMember = catchError(async (req: Request, res: Response) => {
    const { restaurantId, userId } = validatedInput<{ restaurantId: string; userId: string }>(req);
    sendSuccess(res, 200, await teamService.removeMember(actor(req), restaurantId, userId));
});

export const previewInvitation = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await teamService.previewInvitation(validatedInput<{ token: string }>(req).token));
});

export const acceptInvitation = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await teamService.acceptInvitation(actor(req).id, validatedInput<{ token: string; switchAccount?: boolean }>(req)));
});
