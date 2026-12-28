import { Request, Response } from "express";
import * as reviewsService from "./reviews.service";
import { catchError } from "../../utils/catchError";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { CreateReviewInput, ListManagedReviewsQuery, UpdateReviewInput } from "./reviews.types";
import { actorOf } from "../../common/types/actor";

/**
 * HTTP adapter for the Reviews module: read input, call the service, write the
 * response. No queries, no business rules.
 *
 * The list keeps its own envelope - `{ count, reviews }` rather than the
 * `{ items, pagination }` shape Product uses - because the endpoint is not
 * paginated and never has been. `sendPaginated` would have to invent a
 * `pagination` block describing a window that was never applied.
 */

const requireUserId = (req: Request): string => {
    if (!req.user) throw AppError.unauthorized();
    return String(req.user._id);
};

export const getReviews = catchError(async (req: Request, res: Response) => {
    const reviews = await reviewsService.listProductReviews(req.params.productId);
    sendSuccess(res, 200, { message: "Reviews fetched successfully", count: reviews.length, reviews });
});

export const addReviews = catchError(async (req: Request, res: Response) => {
    const input = validatedInput<CreateReviewInput & { productId: string }>(req);
    const review = await reviewsService.addReview(req.params.productId, requireUserId(req), input);
    sendSuccess(res, 201, { message: "Review added successfully", review });
});

export const updateReviews = catchError(async (req: Request, res: Response) => {
    const input = validatedInput<UpdateReviewInput & { id: string }>(req);
    const review = await reviewsService.updateReview(req.params.id, requireUserId(req), input);
    sendSuccess(res, 200, { message: "Review updated successfully", review });
});

export const deleteReviews = catchError(async (req: Request, res: Response) => {
    await reviewsService.deleteReview(req.params.id, requireUserId(req));
    sendSuccess(res, 200, { message: "Review deleted successfully" });
});

export const listManagedReviews = catchError(async (req: Request, res: Response) => {
    if (!req.user) throw AppError.unauthorized();
    sendSuccess(res, 200, await reviewsService.listManagedReviews(actorOf(req.user), validatedInput<ListManagedReviewsQuery>(req)));
});

export const setReviewVisibility = catchError(async (req: Request, res: Response) => {
    if (!req.user) throw AppError.unauthorized();
    const { isHidden } = validatedInput<{ id: string; isHidden: boolean }>(req);
    sendSuccess(res, 200, await reviewsService.setReviewHidden(actorOf(req.user), req.params.id, isHidden));
});
