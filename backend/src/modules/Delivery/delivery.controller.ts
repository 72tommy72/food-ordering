import { Request, Response } from "express";
import * as deliveryService from "./delivery.service";
import { catchError } from "../../utils/catchError";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { actorOf } from "../../common/types/actor";
import { ListZonesQuery, ManageZonesQuery, QuoteQuery, ZoneInput, ZoneUpdateInput } from "./delivery.types";

const actor = (req: Request) => {
    if (!req.user) throw AppError.unauthorized();
    return actorOf(req.user);
};

export const listActiveZones = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await deliveryService.listActiveZones(validatedInput<ListZonesQuery>(req)));
});

export const listZones = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await deliveryService.listZones(validatedInput<ManageZonesQuery>(req)));
});

export const createZone = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 201, await deliveryService.createZone(actor(req), validatedInput<ZoneInput>(req)));
});

export const updateZone = catchError(async (req: Request, res: Response) => {
    const { id: _id, ...input } = validatedInput<ZoneUpdateInput & { id: string }>(req);
    sendSuccess(res, 200, await deliveryService.updateZone(actor(req), req.params.id, input));
});

export const deleteZone = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await deliveryService.deleteZone(actor(req), req.params.id));
});

export const getQuote = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await deliveryService.getQuote(validatedInput<QuoteQuery>(req)));
});

export const locateZone = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await deliveryService.locateZone(validatedInput<{ lat: number; lng: number }>(req)));
});
