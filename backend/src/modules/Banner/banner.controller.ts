import { Request, Response } from "express";
import * as bannerService from "./banner.service";
import { BannerInput, BannerUpdateInput, ImageUpload, ManageBannersQuery, PublicBannersQuery } from "./banner.types";
import { catchError } from "../../utils/catchError";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { actorOf } from "../../common/types/actor";

const actor = (req: Request) => {
    if (!req.user) throw AppError.unauthorized();
    return actorOf(req.user);
};

const toImageUpload = (file?: Express.Multer.File): ImageUpload | undefined =>
    file ? { buffer: file.buffer, mimetype: file.mimetype, size: file.size } : undefined;

export const liveBanners = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await bannerService.liveBanners(validatedInput<PublicBannersQuery>(req)));
});

export const listBanners = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await bannerService.listBanners(validatedInput<ManageBannersQuery>(req)));
});

export const createBanner = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 201, await bannerService.createBanner(actor(req), validatedInput<BannerInput>(req), toImageUpload(req.file)));
});

export const updateBanner = catchError(async (req: Request, res: Response) => {
    const { id, ...input } = validatedInput<BannerUpdateInput & { id: string }>(req);
    sendSuccess(res, 200, await bannerService.updateBanner(actor(req), id, input, toImageUpload(req.file)));
});

export const deleteBanner = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await bannerService.deleteBanner(actor(req), validatedInput<{ id: string }>(req).id));
});
