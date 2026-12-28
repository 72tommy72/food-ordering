import { Request, Response } from "express";
import * as ratingService from "./rating.service";
import { catchError } from "../../utils/catchError";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { actorOf } from "../../common/types/actor";
import { AppError } from "../../common/errors/app-error";
import { RatingInput } from "./rating.service";

const actor = (req: Request) => {
    if (!req.user) throw AppError.unauthorized();
    return actorOf(req.user);
};

export const submit = catchError(async (req: Request, res: Response) => {
    const { id, ...input } = validatedInput<{ id: string } & RatingInput>(req);
    const result = await ratingService.submitRatings(actor(req), id, input);
    sendSuccess(res, 201, result);
});

export const list = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await ratingService.getRatings(actor(req), validatedInput<{ id: string }>(req).id));
});
