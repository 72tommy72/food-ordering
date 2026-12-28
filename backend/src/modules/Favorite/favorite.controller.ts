import { Request, Response } from "express";
import * as favoriteService from "./favorite.service";
import { catchError } from "../../utils/catchError";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { FavoriteKind } from "./favorite.types";

const userIdOf = (req: Request): string => {
    if (!req.user) throw AppError.unauthorized();
    return String(req.user._id);
};

export const listFavorites = catchError(async (req: Request, res: Response) => {
    const { kind } = validatedInput<{ kind?: FavoriteKind }>(req);
    sendSuccess(res, 200, await favoriteService.listFavorites(userIdOf(req), kind));
});

export const listFavoriteIds = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await favoriteService.listFavoriteIds(userIdOf(req)));
});

export const addFavorite = catchError(async (req: Request, res: Response) => {
    const { kind, id } = validatedInput<{ kind: FavoriteKind; id: string }>(req);
    sendSuccess(res, 200, await favoriteService.addFavorite(userIdOf(req), { kind, id }));
});

export const removeFavorite = catchError(async (req: Request, res: Response) => {
    const { kind, id } = validatedInput<{ kind: FavoriteKind; id: string }>(req);
    sendSuccess(res, 200, await favoriteService.removeFavorite(userIdOf(req), { kind, id }));
});
