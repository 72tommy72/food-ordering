import { Request, Response } from "express";
import * as restaurantService from "./restaurant.service";
import { listRestaurantReviews } from "../Order/order.service";
import { catchError } from "../../utils/catchError";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { actorOf } from "../../common/types/actor";
import {
    CreateBranchInput,
    CreateRestaurantInput,
    ListRestaurantsQuery,
    OpeningHoursEntry,
    UpdateBranchInput,
    UpdateRestaurantInput,
} from "./restaurant.types";

const actor = (req: Request) => {
    if (!req.user) throw AppError.unauthorized();
    return actorOf(req.user);
};

/** Multer's `fields()` result, reduced to the bytes the service needs. */
const imagesOf = (req: Request): restaurantService.ImageUploads => {
    const files = (req.files ?? {}) as Record<string, Express.Multer.File[] | undefined>;
    return {
        ...(files.logo?.[0] ? { logo: { buffer: files.logo[0].buffer } } : {}),
        ...(files.cover?.[0] ? { cover: { buffer: files.cover[0].buffer } } : {}),
    };
};

export const listCuisines = catchError(async (_req: Request, res: Response) => {
    sendSuccess(res, 200, restaurantService.listCuisines());
});

export const listRestaurants = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await restaurantService.listRestaurants(validatedInput<ListRestaurantsQuery>(req)));
});

export const restaurantReviews = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await listRestaurantReviews(req.params.id, Number(req.query.limit) || 6));
});

export const getRestaurant = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await restaurantService.getRestaurant(req.params.id));
});

export const getBranch = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await restaurantService.getBranch(req.params.branchId));
});

export const listManagedRestaurants = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await restaurantService.listManagedRestaurants(actor(req), validatedInput<ListRestaurantsQuery>(req)));
});

export const getManagedRestaurant = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await restaurantService.getManagedRestaurant(actor(req), req.params.id));
});

export const createRestaurant = catchError(async (req: Request, res: Response) => {
    const input = validatedInput<CreateRestaurantInput>(req);
    sendSuccess(res, 201, await restaurantService.createRestaurant(actor(req), input, imagesOf(req)));
});

export const updateRestaurant = catchError(async (req: Request, res: Response) => {
    const { id: _id, ...input } = validatedInput<UpdateRestaurantInput & { id: string }>(req);
    const normalised = { ...input, ...(input.ownerId === "" ? { ownerId: null } : {}) };
    sendSuccess(res, 200, await restaurantService.updateRestaurant(actor(req), req.params.id, normalised, imagesOf(req)));
});

export const deleteRestaurant = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await restaurantService.deleteRestaurant(actor(req), req.params.id));
});

export const createBranch = catchError(async (req: Request, res: Response) => {
    const { id: _id, ...input } = validatedInput<CreateBranchInput & { id: string }>(req);
    sendSuccess(res, 201, await restaurantService.createBranch(actor(req), req.params.id, input));
});

export const updateBranch = catchError(async (req: Request, res: Response) => {
    const { branchId: _b, ...input } = validatedInput<UpdateBranchInput & { branchId: string }>(req);
    sendSuccess(res, 200, await restaurantService.updateBranch(actor(req), req.params.branchId, input));
});

export const setBranchHours = catchError(async (req: Request, res: Response) => {
    const { openingHours } = validatedInput<{ openingHours: OpeningHoursEntry[] }>(req);
    sendSuccess(res, 200, await restaurantService.setBranchHours(actor(req), req.params.branchId, openingHours));
});

export const deleteBranch = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await restaurantService.deleteBranch(actor(req), req.params.branchId));
});
