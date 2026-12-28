import { Request, Response } from "express";
import * as categoryService from "./category.service";
import { recordAudit } from "../Audit/audit.service";
import { actorOf } from "../../common/types/actor";
import { catchError } from "../../utils/catchError";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import {
    CreateCategoryInput,
    ImageUpload,
    ListCategoriesQuery,
    UpdateCategoryInput,
} from "./category.types";

/**
 * HTTP adapter for Category: read input, call the service, write the response.
 */

const toImageUpload = (file?: Express.Multer.File): ImageUpload | undefined =>
    file ? { buffer: file.buffer, mimetype: file.mimetype, size: file.size } : undefined;

const requireUserId = (req: Request): string => {
    if (!req.user) throw AppError.unauthorized();
    return String(req.user._id);
};

/**
 * The list keeps its original key, `categoryies`, spelling included: renaming it
 * would break every existing client for no functional gain, and the spelling is
 * already baked into the mounted route path.
 *
 * `pagination` is added alongside it. When the caller supplies no paging
 * parameters the array still holds every category, so the previous contract is
 * intact and the meta simply describes one full page.
 */
/** Administrator changes are recorded as field names only - never values. */
const audit = async (req: Request, action: string, id: string, fields: string[] = []) => {
    if (!req.user) throw AppError.unauthorized();
    await recordAudit(actorOf(req.user), action, "category", id, fields);
};

export const getAllCategories = catchError(async (req: Request, res: Response) => {
    const query = validatedInput<ListCategoriesQuery>(req);
    const { items, meta } = await categoryService.listCategories(query);
    sendSuccess(res, 200, { categoryies: items, pagination: meta });
});

export const getCategory = catchError(async (req: Request, res: Response) => {
    const category = await categoryService.getCategory(req.params.id);
    sendSuccess(res, 200, { category });
});

export const addCategory = catchError(async (req: Request, res: Response) => {
    const input = validatedInput<CreateCategoryInput>(req);
    const category = await categoryService.createCategory(input, toImageUpload(req.file), requireUserId(req));
    await audit(req, "category.create", category._id, [...Object.keys(input), ...(req.file ? ["image"] : [])]);
    sendSuccess(res, 201, { message: "Category created successfully", category });
});

export const updateCategory = catchError(async (req: Request, res: Response) => {
    const input = validatedInput<UpdateCategoryInput & { id: string }>(req);
    const category = await categoryService.updateCategory(req.params.id, input, toImageUpload(req.file));
    await audit(req, "category.update", category._id, [...Object.keys(input).filter((k) => k !== "id"), ...(req.file ? ["image"] : [])]);
    sendSuccess(res, 200, { message: "Category updated successfully", category });
});

export const deleteCategory = catchError(async (req: Request, res: Response) => {
    await categoryService.deleteCategory(req.params.id);
    await audit(req, "category.delete", req.params.id);
    sendSuccess(res, 200, { message: "Category deleted successfully" });
});
