import { productRepository } from "./product.repository";
import { arabicValue } from "../../common/i18n/arabic";
import { categoryRepository } from "../Category/category.repository";
import { toProductResponse, toProductResponseList } from "./product.mapper";
import {
    CreateProductInput,
    ImageUpload,
    ListProductsQuery,
    MenuSection,
    OptionGroupInput,
    ProductResponse,
    ProductUpdateAttributes,
    UpdateProductInput,
} from "./product.types";
import { assertGroupsConsistent } from "./selection";
import { restaurantRepository } from "../Restaurant/restaurant.repository";
import { sectionRepository } from "../MenuSection/section.repository";
import { assertBranchManageable, branchScope, getBranch } from "../Restaurant/restaurant.service";
import { recordAudit } from "../Audit/audit.service";
import { destroyImage, uploadImage } from "../../utils/cloud";
import { AppError } from "../../common/errors/app-error";
import { Page } from "../../common/http/pagination";
import { Actor } from "../../common/types/actor";
import logger from "../../utils/logger";
import { BranchResponse, RestaurantResponse } from "../Restaurant/restaurant.types";

/**
 * Product business layer: each branch's menu.
 *
 * Knows nothing about Express (no req/res, no Multer types) and nothing about
 * Mongoose (no queries, no documents) - it composes the repository, the image
 * store and the module's rules, and hands back the API contract.
 *
 * Reach, in one sentence per audience:
 *  - the public sees products of LISTED restaurants only;
 *  - a vendor manages products of the branches they own - anything else is 404;
 *  - an administrator manages everything.
 */

const IMAGE_FOLDER = "products/images";
const PRODUCT_NOT_FOUND = () => AppError.notFound("Product not found", "PRODUCT_NOT_FOUND");

/** Every product image lives under one folder; that is the only storage detail here. */
const storeImage = (image: ImageUpload) => uploadImage(image.buffer, IMAGE_FOLDER);

/* ------------------------------------------------------------------- reads */

export async function listProducts(query: ListProductsQuery): Promise<Page<ProductResponse>> {
    const branchIds = await restaurantRepository.findListedBranchIds();
    const page = await productRepository.findPage({ ...query, branchIds });
    return { items: toProductResponseList(page.items), meta: page.meta };
}

/** A product of a listed restaurant; anything else does not exist for the public. */
export async function getProduct(id: string): Promise<ProductResponse> {
    const product = await productRepository.findById(id);
    if (!product) throw PRODUCT_NOT_FOUND();
    const listed = await restaurantRepository.findListedBranchIds();
    if (!listed.includes(String(product.branchId))) throw PRODUCT_NOT_FOUND();
    return toProductResponse(product);
}

/** The operator's list: every product in reach, listed or not, on the menu or not. */
export async function listManagedProducts(actor: Actor, query: ListProductsQuery): Promise<Page<ProductResponse>> {
    const scope = await branchScope(actor, "operate");
    const page = await productRepository.findPage({ ...query, branchIds: scope });
    return { items: toProductResponseList(page.items, { forManagement: true }), meta: page.meta };
}

/**
 * A branch's menu as a customer sees it: products on the menu (`available`).
 * When the restaurant has placed products in its own sections, the menu
 * follows them - in the restaurant's order, with anything in no section (or in
 * a hidden one) last. Otherwise it is grouped by platform category, by name.
 * Sold-out items stay visible with `isOrderable: false` - hiding them makes a
 * menu look broken.
 */
export async function getMenu(branchId: string): Promise<{
    branch: BranchResponse;
    restaurant: RestaurantResponse;
    layout: "sections" | "categories";
    sections: MenuSection[];
}> {
    const { branch, restaurant } = await getBranch(branchId);
    const products = toProductResponseList(await productRepository.findByBranch(branchId, true));
    const headings = await sectionRepository.listFor(String(restaurant._id), true);
    const byId = new Map(headings.map((h) => [String(h._id), h]));

    if (products.some((p) => p.sectionId && byId.has(p.sectionId))) {
        const groups = new Map<string, MenuSection>(
            headings.map((h) => [String(h._id), { section: { _id: String(h._id), name: h.name, nameAr: h.nameAr ?? null }, category: null, products: [] }])
        );
        const rest: MenuSection = { section: null, category: null, products: [] };
        for (const product of products) (product.sectionId && groups.get(product.sectionId) ? groups.get(product.sectionId)! : rest).products.push(product);
        const ordered = [...groups.values(), rest].filter((g) => g.products.length > 0);
        return { branch, restaurant, layout: "sections", sections: ordered };
    }

    const sections = new Map<string, MenuSection>();
    for (const product of products) {
        const key = product.category?._id ?? "";
        if (!sections.has(key)) sections.set(key, { section: null, category: product.category, products: [] });
        sections.get(key)!.products.push(product);
    }
    const ordered = [...sections.values()].sort((a, b) => {
        if (!a.category) return 1;
        if (!b.category) return -1;
        return a.category.name.localeCompare(b.category.name);
    });
    return { branch, restaurant, layout: "categories", sections: ordered };
}

/** A section must be one of the product's own restaurant. */
async function assertSectionFits(branchId: string, sectionId: string | null | undefined): Promise<void> {
    if (!sectionId) return;
    const [section, pair] = await Promise.all([sectionRepository.findById(sectionId), restaurantRepository.findBranchWithRestaurant(branchId)]);
    if (!section || !pair || String(section.restaurantId) !== String(pair.restaurant._id)) {
        throw AppError.notFound("Menu section not found", "SECTION_NOT_FOUND");
    }
}

/* ------------------------------------------------------------------ writes */

/**
 * A `category` must name one that exists - the other half of the rule Category
 * enforces when it refuses to delete a category products still reference.
 */
async function assertCategoryExists(categoryId: string | undefined): Promise<void> {
    if (categoryId === undefined) return;
    if (!(await categoryRepository.existsById(categoryId))) {
        throw AppError.notFound("Category not found", "CATEGORY_NOT_FOUND");
    }
}

/** A product the caller may manage - or 404, whether it is missing or merely not theirs. */
async function findManageable(actor: Actor, id: string) {
    const product = await productRepository.findById(id);
    if (!product) throw PRODUCT_NOT_FOUND();
    try {
        await assertBranchManageable(actor, String(product.branchId));
    } catch (error) {
        if ((error as AppError).statusCode === 404) throw PRODUCT_NOT_FOUND();
        throw error;
    }
    return product;
}

const normaliseGroups = (groups: OptionGroupInput[]): OptionGroupInput[] => {
    assertGroupsConsistent(groups);
    return groups.map((g) => ({
        ...g,
        nameAr: arabicValue(g.nameAr),
        options: g.options.map((o) => ({ ...o, nameAr: arabicValue(o.nameAr), available: o.available ?? true, priceDelta: o.priceDelta ?? 0 })),
    }));
};

/**
 * An image is mandatory, `available` defaults to true, and authorship comes
 * from the authenticated user. The branch must be one the caller manages; the
 * checks run BEFORE the upload so a refused request costs no asset round-trip,
 * and a failed write takes the uploaded asset down again.
 */
export async function createProduct(
    actor: Actor,
    input: CreateProductInput,
    image: ImageUpload | undefined
): Promise<ProductResponse> {
    if (!image) throw AppError.badRequest("Product image is required", "IMAGE_REQUIRED");

    await assertBranchManageable(actor, input.branchId);
    await assertCategoryExists(input.category);
    await assertSectionFits(input.branchId, input.sectionId);
    const optionGroups = normaliseGroups(input.optionGroups ?? []);

    const stored = await storeImage(image);

    try {
        const product = await productRepository.create({
            branchId: input.branchId,
            name: input.name,
            nameAr: arabicValue(input.nameAr),
            description: input.description,
            descriptionAr: arabicValue(input.descriptionAr),
            price: input.price,
            quantity: input.quantity,
            available: input.available ?? true,
            ...(input.chefPick ? { chefPick: true } : {}),
            category: input.category,
            ...(input.sectionId ? { sectionId: input.sectionId } : {}),
            image: stored,
            optionGroups,
            createdBy: actor.id,
        });
        await recordAudit(actor, "product.create", "product", String(product._id), [
            "name",
            "description",
            "price",
            "quantity",
            "category",
            "image",
            ...(input.sectionId ? ["sectionId"] : []),
            ...(arabicValue(input.nameAr) ? ["nameAr"] : []),
            ...(arabicValue(input.descriptionAr) ? ["descriptionAr"] : []),
            ...(input.optionGroups?.length ? ["optionGroups"] : []),
        ]);
        return toProductResponse(product, { forManagement: true });
    } catch (error) {
        await destroyImage(stored.id);
        logger.warn(`Rolled back orphaned upload ${stored.id} after failed product create`);
        throw error;
    }
}

/**
 * Partial update. Order of effects: find (and check reach), upload the new
 * image, write the document, and only then remove the old asset - so a failure
 * never leaves the product pointing at an image that is already gone.
 */
export async function updateProduct(
    actor: Actor,
    id: string,
    input: UpdateProductInput,
    image?: ImageUpload
): Promise<ProductResponse> {
    const attributes: ProductUpdateAttributes = {};

    if (input.name !== undefined) attributes.name = input.name;
    if (input.description !== undefined) attributes.description = input.description;
    if (input.nameAr !== undefined) attributes.nameAr = arabicValue(input.nameAr);
    if (input.descriptionAr !== undefined) attributes.descriptionAr = arabicValue(input.descriptionAr);
    if (input.price !== undefined) attributes.price = input.price;
    if (input.quantity !== undefined) attributes.quantity = input.quantity;
    if (input.available !== undefined) attributes.available = input.available;
    if (input.chefPick !== undefined) attributes.chefPick = input.chefPick;
    if (input.category !== undefined) attributes.category = input.category;
    if (input.sectionId !== undefined) attributes.sectionId = input.sectionId || null;
    if (input.optionGroups !== undefined) attributes.optionGroups = normaliseGroups(input.optionGroups);

    /**
     * A PATCH has to ask for something. Checked here rather than in Joi because
     * the schema never sees `req.file`, and before the lookup so an empty PATCH
     * answers 422 rather than 404.
     */
    if (!image && Object.keys(attributes).length === 0) {
        throw new AppError("Validation failed", 422, "VALIDATION_ERROR", [
            { field: "body", message: "Supply at least one field to change, or a replacement image" },
        ]);
    }

    const existing = await findManageable(actor, id);
    await assertCategoryExists(attributes.category);
    await assertSectionFits(String(existing.branchId), attributes.sectionId);

    const previousImageId = existing.image?.id;
    if (image) attributes.image = await storeImage(image);

    let updated;
    try {
        updated = await productRepository.updateById(id, attributes);
    } catch (error) {
        if (attributes.image) await destroyImage(attributes.image.id);
        throw error;
    }

    // Deleted between the read and the write.
    if (!updated) {
        if (attributes.image) await destroyImage(attributes.image.id);
        throw PRODUCT_NOT_FOUND();
    }

    if (attributes.image && previousImageId && previousImageId !== attributes.image.id) {
        await destroyImage(previousImageId);
    }

    await recordAudit(actor, "product.update", "product", id, Object.keys(attributes));
    return toProductResponse(updated, { forManagement: true });
}

export async function deleteProduct(actor: Actor, id: string): Promise<void> {
    await findManageable(actor, id);
    const deleted = await productRepository.deleteById(id);
    if (!deleted) throw PRODUCT_NOT_FOUND();

    // Best-effort: the product is already gone, a stale asset must not fail the request.
    await destroyImage(deleted.image?.id);
    await recordAudit(actor, "product.delete", "product", id);
}
