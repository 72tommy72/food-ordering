import { Request, Response } from "express";
import * as productService from "./product.service";
import { catchError } from "../../utils/catchError";
import { AppError } from "../../common/errors/app-error";
import { sendPaginated, sendSuccess } from "../../common/http/api-response";
import { validatedInput } from "../../middlewares/validation.middleware";
import { actorOf } from "../../common/types/actor";
import {
    CreateProductInput,
    ImageUpload,
    ListProductsQuery,
    UpdateProductInput,
} from "./product.types";

/**
 * HTTP adapter for the Product module: read input, call the service, write the
 * response. No queries, no business rules, no image-store details.
 */

/** Multer's file type is an HTTP concern; the service is given only the bytes. */
const toImageUpload = (file?: Express.Multer.File): ImageUpload | undefined =>
    file ? { buffer: file.buffer, mimetype: file.mimetype, size: file.size } : undefined;

const actor = (req: Request) => {
    if (!req.user) throw AppError.unauthorized();
    return actorOf(req.user);
};

export const getAllProducts = catchError(async (req: Request, res: Response) => {
    const query = validatedInput<ListProductsQuery>(req);
    const { items, meta } = await productService.listProducts(query);
    sendPaginated(res, "products", items, meta);
});

export const getProduct = catchError(async (req: Request, res: Response) => {
    const product = await productService.getProduct(req.params.id);
    sendSuccess(res, 200, { product });
});

export const listManagedProducts = catchError(async (req: Request, res: Response) => {
    const { items, meta } = await productService.listManagedProducts(actor(req), validatedInput<ListProductsQuery>(req));
    sendPaginated(res, "products", items, meta);
});

export const getBranchMenu = catchError(async (req: Request, res: Response) => {
    sendSuccess(res, 200, await productService.getMenu(req.params.branchId));
});

export const addProduct = catchError(async (req: Request, res: Response) => {
    const input = validatedInput<CreateProductInput>(req);
    const product = await productService.createProduct(actor(req), input, toImageUpload(req.file));
    sendSuccess(res, 201, { message: "Product created successfully", product });
});

export const updateProduct = catchError(async (req: Request, res: Response) => {
    const { id: _id, ...input } = validatedInput<UpdateProductInput & { id: string }>(req);
    const product = await productService.updateProduct(actor(req), req.params.id, input, toImageUpload(req.file));
    sendSuccess(res, 200, { message: "Product updated successfully", product });
});

export const deleteProduct = catchError(async (req: Request, res: Response) => {
    await productService.deleteProduct(actor(req), req.params.id);
    sendSuccess(res, 200, { message: "Product deleted successfully" });
});
