import { Request, Response } from "express";
import * as driverService from "./driver.service";
import { catchError } from "../../utils/catchError";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { actorOf } from "../../common/types/actor";
import { ListDriversQuery, LocationInput, SetDriverActiveInput, UpdateMyProfileInput } from "./driver.types";

const requireUser = (req: Request) => {
    if (!req.user) throw AppError.unauthorized();
    return req.user;
};

export const getMyDriverProfile = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await driverService.getMyProfile(String(requireUser(req)._id)));
});

export const updateMyDriverProfile = catchError(async (req: Request, res: Response) => {
    const input = validatedInput<UpdateMyProfileInput>(req);
    sendSuccess(res, 200, await driverService.updateMyProfile(String(requireUser(req)._id), input));
});

export const listDrivers = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await driverService.listDrivers(validatedInput<ListDriversQuery>(req), actorOf(requireUser(req))));
});

export const setDriverActive = catchError(async (req: Request, res: Response) => {
    const { id, isActive } = validatedInput<SetDriverActiveInput>(req);
    sendSuccess(res, 200, await driverService.setDriverActive(actorOf(requireUser(req)), id, isActive));
});

export const updateMyLocation = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await driverService.updateMyLocation(String(requireUser(req)._id), validatedInput<LocationInput>(req)));
});
