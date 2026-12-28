import { Types } from "mongoose";
import { bannerRepository, BannerAttributes, BannerRecord } from "./banner.repository";
import { toBannerResponse, toManagedBannerResponse } from "./banner.mapper";
import {
    BannerInput,
    BannerResponse,
    BannerUpdateInput,
    ImageUpload,
    ManagedBannerPage,
    ManagedBannerResponse,
    ManageBannersQuery,
    PublicBannersQuery,
} from "./banner.types";
import type { BannerLinkType } from "./banner.model";
import { restaurantRepository } from "../Restaurant/restaurant.repository";
import { productRepository } from "../Product/product.repository";
import { categoryRepository } from "../Category/category.repository";
import { deliveryRepository } from "../Delivery/delivery.repository";
import { CUISINES } from "../Restaurant/restaurant.types";
import { recordAudit } from "../Audit/audit.service";
import { AppError } from "../../common/errors/app-error";
import { Actor } from "../../common/types/actor";
import { arabicValue } from "../../common/i18n/arabic";
import { destroyImage, uploadImage } from "../../utils/cloud";
import logger from "../../utils/logger";

/**
 * Home-screen banners. Administrators create them with an image, an optional
 * link, optional zones and an optional run; the app reads the live ones for
 * the customer's zone. A banner whose target has gone (a restaurant unlisted,
 * a dish taken off the menu) is simply not shown - it is not an error.
 */

const IMAGE_FOLDER = "banners/images";
const PUBLIC_LIMIT = 20;

const BANNER_NOT_FOUND = () => AppError.notFound("Banner not found", "BANNER_NOT_FOUND");
const invalid = (field: string, message: string) => new AppError("Validation failed", 422, "VALIDATION_ERROR", [{ field, message }]);

/** The link as stored, after checking its target exists. */
async function resolveLink(type: BannerLinkType, target: string | undefined): Promise<{ type: BannerLinkType; target?: string }> {
    const value = target?.trim() ?? "";
    if (type === "none") return { type };
    if (!value) throw invalid("linkTarget", `A ${type} link needs linkTarget`);
    if ((type === "restaurant" || type === "product" || type === "category") && !Types.ObjectId.isValid(value)) {
        throw invalid("linkTarget", `A ${type} link needs the ${type}'s id`);
    }

    switch (type) {
        case "restaurant":
            if (!(await restaurantRepository.existsById(value).catch(() => false))) throw AppError.notFound("The linked restaurant does not exist", "LINK_TARGET_NOT_FOUND");
            break;
        case "product":
            if ((await productRepository.findManyByIds([value])).length === 0) throw AppError.notFound("The linked product does not exist", "LINK_TARGET_NOT_FOUND");
            break;
        case "category":
            if (!(await categoryRepository.existsById(value).catch(() => false))) throw AppError.notFound("The linked category does not exist", "LINK_TARGET_NOT_FOUND");
            break;
        case "cuisine":
            if (!(CUISINES as readonly string[]).includes(value.toLowerCase())) throw invalid("linkTarget", `"${value}" is not a cuisine`);
            return { type, target: value.toLowerCase() };
        case "url": {
            let url: URL;
            try {
                url = new URL(value);
            } catch {
                throw invalid("linkTarget", "A url link needs a full https:// address");
            }
            if (url.protocol !== "https:") throw invalid("linkTarget", "A url link must use https://");
            return { type, target: url.toString() };
        }
    }
    // Ids are stored in one spelling, so the public read can match them.
    return { type, target: new Types.ObjectId(value).toHexString() };
}

async function assertZones(zoneIds: string[] | undefined): Promise<void> {
    if (!zoneIds?.length) return;
    const unique = [...new Set(zoneIds)];
    if ((await deliveryRepository.countExisting(unique)) !== unique.length) throw AppError.notFound("A delivery zone in zoneIds does not exist", "ZONE_NOT_FOUND");
}

function assertRun(startsAt: Date, endsAt: Date | null | undefined): void {
    if (endsAt && endsAt <= startsAt) throw invalid("endsAt", "endsAt must be after startsAt");
}

/* ------------------------------------------------------------------ public */

/**
 * What the home screen shows: live banners for the customer's zone (plus the
 * ones shown everywhere), in the administrators' order. Without a zone, only
 * the banners shown everywhere.
 */
export async function liveBanners(query: PublicBannersQuery): Promise<{ banners: BannerResponse[] }> {
    const candidates = await bannerRepository.findLive(query.zoneId, new Date(), PUBLIC_LIMIT * 2);

    // Drop the ones whose target a customer could not open right now.
    const listedBranches = new Set(await restaurantRepository.findListedBranchIds());
    const restaurantIds = candidates.filter((b) => b.link?.type === "restaurant").map((b) => b.link.target!);
    const productIds = candidates.filter((b) => b.link?.type === "product").map((b) => b.link.target!);
    const [restaurants, products] = await Promise.all([restaurantRepository.findManyByIds(restaurantIds), productRepository.findManyByIds(productIds)]);
    const listedRestaurants = new Set(restaurants.filter((r) => r.isActive).map((r) => String(r._id)));
    const orderableProducts = new Set(products.filter((p) => p.available && listedBranches.has(String(p.branchId))).map((p) => String(p._id)));

    const shown = candidates.filter((b) => {
        if (b.link?.type === "restaurant") return listedRestaurants.has(b.link.target!);
        if (b.link?.type === "product") return orderableProducts.has(b.link.target!);
        return true;
    });
    return { banners: shown.slice(0, PUBLIC_LIMIT).map(toBannerResponse) };
}

/* -------------------------------------------------------------- management */

export async function listBanners(query: ManageBannersQuery): Promise<ManagedBannerPage> {
    const page = await bannerRepository.findPage(query);
    const now = new Date();
    return { banners: page.items.map((b) => toManagedBannerResponse(b, now)), pagination: page.meta };
}

const textFields = (input: BannerUpdateInput): BannerAttributes => ({
    ...(input.title !== undefined ? { title: input.title } : {}),
    ...(input.titleAr !== undefined ? { titleAr: arabicValue(input.titleAr) } : {}),
    ...(input.subtitle !== undefined ? { subtitle: input.subtitle?.trim() || null } : {}),
    ...(input.subtitleAr !== undefined ? { subtitleAr: arabicValue(input.subtitleAr) } : {}),
});

export async function createBanner(actor: Actor, input: BannerInput, image: ImageUpload | undefined): Promise<{ message: string; banner: ManagedBannerResponse }> {
    if (!image) throw AppError.badRequest("A banner needs an image", "IMAGE_REQUIRED");
    const link = await resolveLink(input.linkType ?? "none", input.linkTarget);
    await assertZones(input.zoneIds);
    const startsAt = input.startsAt ?? new Date();
    assertRun(startsAt, input.endsAt);

    const stored = await uploadImage(image.buffer, IMAGE_FOLDER);
    let banner: BannerRecord;
    try {
        banner = await bannerRepository.create({
            ...textFields(input),
            image: stored,
            link,
            zoneIds: [...new Set(input.zoneIds ?? [])],
            startsAt,
            ...(input.endsAt ? { endsAt: input.endsAt } : {}),
            isActive: input.isActive ?? true,
            sortOrder: input.sortOrder ?? 0,
            createdBy: actor.id,
        });
    } catch (error) {
        await destroyImage(stored.id);
        logger.warn(`Rolled back orphaned upload ${stored.id} after failed banner create`);
        throw error;
    }
    await recordAudit(actor, "banner.create", "banner", String(banner._id), ["image", ...Object.keys(input)]);
    return { message: "Banner created", banner: toManagedBannerResponse(banner) };
}

export async function updateBanner(
    actor: Actor,
    id: string,
    input: BannerUpdateInput,
    image: ImageUpload | undefined
): Promise<{ message: string; banner: ManagedBannerResponse }> {
    const existing = await bannerRepository.findById(id);
    if (!existing) throw BANNER_NOT_FOUND();

    const attributes: BannerAttributes = textFields(input);
    if (input.linkType !== undefined || input.linkTarget !== undefined) {
        attributes.link = await resolveLink(input.linkType ?? existing.link.type, input.linkTarget ?? existing.link.target);
    }
    if (input.zoneIds !== undefined) {
        await assertZones(input.zoneIds);
        attributes.zoneIds = [...new Set(input.zoneIds)];
    }
    if (input.startsAt !== undefined) attributes.startsAt = input.startsAt;
    const endsAt = (input.endsAt as unknown) === "" ? null : input.endsAt;
    if (endsAt !== undefined) attributes.endsAt = endsAt;
    if (input.isActive !== undefined) attributes.isActive = input.isActive;
    if (input.sortOrder !== undefined) attributes.sortOrder = input.sortOrder;
    assertRun(attributes.startsAt ?? existing.startsAt, endsAt === undefined ? existing.endsAt : endsAt);

    if (Object.keys(attributes).length === 0 && !image) throw invalid("body", "Supply at least one field to change, or a new image");

    if (image) attributes.image = await uploadImage(image.buffer, IMAGE_FOLDER);
    let updated: BannerRecord | null;
    try {
        updated = await bannerRepository.updateById(id, attributes);
    } catch (error) {
        if (attributes.image) await destroyImage(attributes.image.id);
        throw error;
    }
    if (!updated) {
        if (attributes.image) await destroyImage(attributes.image.id);
        throw BANNER_NOT_FOUND();
    }
    if (attributes.image) await destroyImage(existing.image.id);

    await recordAudit(actor, "banner.update", "banner", id, [...Object.keys(input).filter((k) => k !== "id"), ...(image ? ["image"] : [])]);
    return { message: "Banner updated", banner: toManagedBannerResponse(updated) };
}

export async function deleteBanner(actor: Actor, id: string): Promise<{ message: string }> {
    const deleted = await bannerRepository.deleteById(id);
    if (!deleted) throw BANNER_NOT_FOUND();
    await destroyImage(deleted.image.id);
    await recordAudit(actor, "banner.delete", "banner", id);
    return { message: "Banner deleted" };
}
