import { Request, Response } from "express";
import * as sectionService from "./section.service";
import { catchError } from "../../utils/catchError";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { actorOf } from "../../common/types/actor";

const actor = (req: Request) => {
    if (!req.user) throw AppError.unauthorized();
    return actorOf(req.user);
};

type SectionInput = { name: string; nameAr?: string | null; sortOrder?: number; isActive?: boolean };

export const publicSections = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await sectionService.publicSections(validatedInput<{ id: string }>(req).id));
});

export const managedSections = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await sectionService.managedSections(actor(req), validatedInput<{ id: string }>(req).id));
});

export const createSection = catchError(async (req: Request, res: Response) => {
    const { id, ...input } = validatedInput<{ id: string } & SectionInput>(req);
    sendSuccess(res, 201, await sectionService.createSection(actor(req), id, input));
});

export const updateSection = catchError(async (req: Request, res: Response) => {
    const { sectionId, ...input } = validatedInput<{ sectionId: string } & Partial<SectionInput>>(req);
    sendSuccess(res, 200, await sectionService.updateSection(actor(req), sectionId, input));
});

export const reorderSections = catchError(async (req: Request, res: Response) => {
    const { id, sectionIds } = validatedInput<{ id: string; sectionIds: string[] }>(req);
    sendSuccess(res, 200, await sectionService.reorderSections(actor(req), id, sectionIds));
});

export const deleteSection = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await sectionService.deleteSection(actor(req), validatedInput<{ sectionId: string }>(req).sectionId));
});
