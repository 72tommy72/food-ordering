import { Request, Response } from "express";
import * as addressService from "./address.service";
import { catchError } from "../../utils/catchError";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { AddressInput, AddressUpdateInput } from "./address.types";

const userIdOf = (req: Request): string => {
    if (!req.user) throw AppError.unauthorized();
    return String(req.user._id);
};

export const listAddresses = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await addressService.listAddresses(userIdOf(req)));
});

export const getAddress = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await addressService.getAddress(userIdOf(req), req.params.id));
});

export const createAddress = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 201, await addressService.createAddress(userIdOf(req), validatedInput<AddressInput>(req)));
});

export const updateAddress = catchError(async (req: Request, res: Response) => {
    const { id: _id, ...input } = validatedInput<AddressUpdateInput & { id: string }>(req);
    sendSuccess(res, 200, await addressService.updateAddress(userIdOf(req), req.params.id, input));
});

export const setDefaultAddress = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await addressService.setDefaultAddress(userIdOf(req), req.params.id));
});

export const deleteAddress = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await addressService.deleteAddress(userIdOf(req), req.params.id));
});
