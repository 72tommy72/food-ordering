import { Request, Response } from "express";
import * as issueService from "./issue.service";
import { IssueCategory, IssueStatus } from "./issue.model";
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

/** The photos multer parsed from a multipart request; none for a JSON one. */
const photosOf = (req: Request) => ((req.files as Express.Multer.File[] | undefined) ?? []).map((f) => ({ buffer: f.buffer }));

export const reportIssue = catchError(async (req: Request, res: Response) => {
    const input = validatedInput<{ orderId: string; category: IssueCategory; description: string; items?: Array<{ productId: string; quantity: number }> }>(req);
    sendSuccess(res, 201, await issueService.reportIssue(actor(req).id, input, photosOf(req)));
});

export const listIssues = catchError(async (req: Request, res: Response) => {
    const query = validatedInput<
        PaginationParams & { status?: IssueStatus; category?: IssueCategory; orderId?: string; restaurantId?: string; customerId?: string; sort?: "recent" | "oldest" | "newest" }
    >(req);
    sendSuccess(res, 200, await issueService.listIssues(actor(req), query));
});

export const getIssue = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await issueService.getIssue(actor(req), validatedInput<{ id: string }>(req).id));
});

export const postMessage = catchError(async (req: Request, res: Response) => {
    const { id, body } = validatedInput<{ id: string; body: string }>(req);
    sendSuccess(res, 201, await issueService.postMessage(actor(req), id, body ?? "", photosOf(req)));
});

export const resolveIssue = catchError(async (req: Request, res: Response) => {
    const { id, ...input } = validatedInput<{ id: string } & issueService.ResolveInput>(req);
    sendSuccess(res, 200, await issueService.resolveIssue(actor(req), id, input));
});

export const rejectIssue = catchError(async (req: Request, res: Response) => {
    const { id, note } = validatedInput<{ id: string; note: string }>(req);
    sendSuccess(res, 200, await issueService.rejectIssue(actor(req), id, note));
});
