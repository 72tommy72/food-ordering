import { categoryRepository } from "./category.repository";
import { arabicValue } from "../../common/i18n/arabic";
import { productRepository } from "../Product/product.repository";
import { toCategoryResponse, toCategoryResponseList } from "./category.mapper";
import {
    CategoryResponse,
    CategoryUpdateAttributes,
    CreateCategoryInput,
    ImageUpload,
    ListCategoriesQuery,
    UpdateCategoryInput,
} from "./category.types";
import { destroyImage, uploadImage } from "../../utils/cloud";
import { AppError } from "../../common/errors/app-error";
import { Page } from "../../common/http/pagination";
import logger from "../../utils/logger";

/**
 * Category business layer. No Express types, no Mongoose - it composes the
 * repository, the image store and the module's rules.
 */

const IMAGE_FOLDER = "categories/images";

const storeImage = (image: ImageUpload) => uploadImage(image.buffer, IMAGE_FOLDER);

export async function listCategories(query: ListCategoriesQuery): Promise<Page<CategoryResponse>> {
    const page = await categoryRepository.findMany(query);
    return { items: toCategoryResponseList(page.items), meta: page.meta };
}

export async function getCategory(id: string): Promise<CategoryResponse> {
    const category = await categoryRepository.findById(id);
    if (!category) throw AppError.notFound("Category not found", "CATEGORY_NOT_FOUND");
    return toCategoryResponse(category);
}

/**
 * Rules unchanged: an image is mandatory, the name is unique (enforced by the
 * schema index and surfaced as 409 by the central handler), and authorship comes
 * from the authenticated admin rather than the request body.
 */
export async function createCategory(
    input: CreateCategoryInput,
    image: ImageUpload | undefined,
    createdBy: string
): Promise<CategoryResponse> {
    if (!image) throw AppError.badRequest("Category image is required", "IMAGE_REQUIRED");

    const stored = await storeImage(image);

    try {
        const category = await categoryRepository.create({
            name: input.name,
            ...(arabicValue(input.nameAr) ? { nameAr: arabicValue(input.nameAr) } : {}),
            image: stored,
            createdBy,
        });
        return toCategoryResponse(category);
    } catch (error) {
        await destroyImage(stored.id);
        logger.warn(`Rolled back orphaned upload ${stored.id} after failed category create`);
        throw error;
    }
}

/**
 * Partial update: a new name, a new image, or both.
 *
 * BUGFIX (proven by the pre-migration baseline): the previous version uploaded
 * the replacement image and then called `save()` with no protection. Renaming a
 * category to a name that is already taken made the write fail with a duplicate
 * key while the freshly uploaded asset stayed in Cloudinary forever - the
 * baseline recorded 0 cleanup calls on exactly that path. The upload is now
 * rolled back when the write does not succeed, which is what the create path
 * already did.
 *
 * The order of effects is otherwise unchanged: upload, write, and only then drop
 * the previous asset, so a failure never leaves a category pointing at an image
 * that is already gone.
 */
export async function updateCategory(
    id: string,
    input: UpdateCategoryInput,
    image?: ImageUpload
): Promise<CategoryResponse> {
    const existing = await categoryRepository.findById(id);
    if (!existing) throw AppError.notFound("Category not found", "CATEGORY_NOT_FOUND");

    const previousImageId = existing.image?.id;
    const attributes: CategoryUpdateAttributes = {};

    if (input.name !== undefined) attributes.name = input.name;
    if (input.nameAr !== undefined) attributes.nameAr = arabicValue(input.nameAr);
    if (image) attributes.image = await storeImage(image);

    let updated;
    try {
        updated = await categoryRepository.updateById(id, attributes);
    } catch (error) {
        if (attributes.image) {
            await destroyImage(attributes.image.id);
            logger.warn(`Rolled back orphaned upload ${attributes.image.id} after failed category update`);
        }
        throw error;
    }

    // Deleted between the read and the write.
    if (!updated) {
        if (attributes.image) await destroyImage(attributes.image.id);
        throw AppError.notFound("Category not found", "CATEGORY_NOT_FOUND");
    }

    if (attributes.image && previousImageId && previousImageId !== attributes.image.id) {
        await destroyImage(previousImageId);
    }

    return toCategoryResponse(updated);
}

/**
 * Deleting a category that products still point at is refused, not absorbed.
 *
 * The alternatives were both worse and both were rejected: cascading would let
 * one DELETE destroy an unbounded amount of unrelated catalogue, and nulling the
 * reference would edit products the caller never named. Refusing leaves the
 * decision with the operator, who can move or remove the products first.
 *
 * The count and the delete are two operations, so a product created against this
 * category in the instant between them would still slip through. That window is
 * as narrow as this architecture allows, and the other side of it is closed:
 * Product now refuses to store a `category` that does not exist, so the only way
 * in is a create that overlaps this delete exactly.
 */
export async function deleteCategory(id: string): Promise<void> {
    const inUse = await productRepository.countByCategory(id);
    if (inUse > 0) {
        throw AppError.conflict(
            `Category is used by ${inUse} product${inUse === 1 ? "" : "s"}`,
            "CATEGORY_IN_USE"
        );
    }

    const deleted = await categoryRepository.deleteById(id);
    if (!deleted) throw AppError.notFound("Category not found", "CATEGORY_NOT_FOUND");

    // Best-effort: the row is already gone, and `destroyImage` is contracted not
    // to throw, so a stale asset cannot fail a delete that already succeeded.
    await destroyImage(deleted.image?.id);
}
