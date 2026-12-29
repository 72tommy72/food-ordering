import { Types } from "mongoose";
import { financeRepository } from "../Finance/finance.repository";
import { balancesOf } from "../Finance/finance.fold";
import { arabicValue } from "../../common/i18n/arabic";
import { BranchRecord, RestaurantRecord, restaurantRepository } from "./restaurant.repository";
import { toBranchResponse, toRestaurantResponse } from "./restaurant.mapper";
import { normaliseHours, isOpenAt } from "./opening-hours";
import {
    BranchDetailResponse,
    BranchResponse,
    BranchUpdateAttributes,
    CUISINES, CUISINE_ARABIC, CUISINE_GROUP, CUISINE_GROUPS,
    CreateBranchInput,
    CreateRestaurantInput,
    Cuisine,
    CuisineGroupKey,
    ImageRef,
    ListRestaurantsQuery,
    OpeningHoursEntry,
    RestaurantDetailResponse,
    RestaurantListResponse,
    RestaurantResponse,
    RestaurantUpdateAttributes,
    UpdateBranchInput,
    UpdateRestaurantInput,
} from "./restaurant.types";
import { authRepository } from "../Auth/auth.repository";
import { deliveryRepository } from "../Delivery/delivery.repository";
import { getPlatformSettings } from "../Settings/settings.service";
import { recordAudit } from "../Audit/audit.service";
import { destroyImage, uploadImage } from "../../utils/cloud";
import { AppError } from "../../common/errors/app-error";
import { Actor } from "../../common/types/actor";
import logger from "../../utils/logger";

/**
 * Restaurant business layer: the public catalogue of restaurants and branches,
 * and their management by administrators and owning vendors.
 *
 * Every management operation resolves the caller's reach from ownership first
 * and answers 404 - never 403 - for a restaurant or branch outside it, so a
 * vendor cannot learn that somebody else's record exists.
 */

export interface ImageUploads {
    logo?: { buffer: Buffer };
    cover?: { buffer: Buffer };
}

import { sectionRepository } from "../MenuSection/section.repository";
import { teamRepository } from "../Team/team.repository";
import { disconnectUser } from "../Realtime/realtime.hub";

const RESTAURANT_NOT_FOUND = () => AppError.notFound("Restaurant not found", "RESTAURANT_NOT_FOUND");
const BRANCH_NOT_FOUND = () => AppError.notFound("Branch not found", "BRANCH_NOT_FOUND");
/** Staff can already see the restaurant, so they are told why rather than shown a 404. */
export const OWNER_ONLY = () => AppError.forbidden("Only the restaurant's owner can do this", "OWNER_ONLY");

/* -------------------------------------------------------------------------- */
/* Scope                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * What a vendor needs a restaurant for. OPERATE - orders, the menu, branch
 * hours and details, complaints, reviews: the owner and the restaurant's staff.
 * OWN - money (finance, reports, coupons), the restaurant's profile, opening
 * and closing branches, and the team: the owner alone.
 */
export type Reach = "operate" | "own";

/** The restaurants a vendor reaches: the ones they own, plus - to operate - the ones they staff. */
export async function vendorRestaurantIds(vendorId: string, need: Reach): Promise<string[]> {
    const owned = (await restaurantRepository.findOwnedBy(vendorId)).map((r) => String(r._id));
    if (need === "own") return owned;
    return [...new Set([...owned, ...(await teamRepository.restaurantIdsOf(vendorId))])];
}

/** How a vendor stands with one restaurant record: "owner", "staff" or null. */
export async function accessTo(actor: Actor, restaurant: Pick<RestaurantRecord, "_id" | "ownerId">): Promise<"owner" | "staff" | null> {
    if (actor.role !== "vendor") return null;
    if (restaurant.ownerId && String(restaurant.ownerId) === actor.id) return "owner";
    return (await teamRepository.isMember(String(restaurant._id), actor.id)) ? "staff" : null;
}

/**
 * THE vendor-scope decision, made in one place for every module that needs it
 * (orders, reports, menus): `undefined` means "everything" (an administrator),
 * an array means "only these branches" (a vendor - possibly empty, which
 * matches nothing), and any other role is refused. `need` says whether staff
 * count (see `Reach`).
 */
export async function branchScope(actor: Actor, need: Reach): Promise<string[] | undefined> {
    if (actor.role === "admin") return undefined;
    if (actor.role === "vendor") return restaurantRepository.findBranchIdsOfRestaurants(await vendorRestaurantIds(actor.id, need));
    throw AppError.forbidden("You are not allowed to access this resource", "FORBIDDEN");
}

/**
 * A restaurant the caller may work on - or null. Administrators reach every
 * restaurant; a vendor the ones they own, and with `operate` the ones they
 * staff. Callers answer 404 on null, so nobody learns a record exists. Staff
 * asking for owner-only work are refused with 403 OWNER_ONLY instead.
 */
export async function restaurantInReach(actor: Actor, restaurantId: string, need: Reach): Promise<RestaurantRecord | null> {
    if (actor.role !== "admin" && actor.role !== "vendor") return null;
    const restaurant = await restaurantRepository.findById(restaurantId);
    if (!restaurant || actor.role === "admin") return restaurant;
    const access = await accessTo(actor, restaurant);
    if (access === "staff" && need === "own") throw OWNER_ONLY();
    return access ? restaurant : null;
}

/** The owner filter a write applies: none for an admin, the caller for a vendor. */
const ownerScope = (actor: Actor): string | undefined => (actor.role === "vendor" ? actor.id : undefined);

/**
 * A branch the caller may manage, with its restaurant - or 404. Used by this
 * module and by Product (a vendor's menu), so "may this vendor touch this
 * branch" is answered by one function.
 */
export async function assertBranchManageable(
    actor: Actor,
    branchId: string,
    need: Reach = "operate"
): Promise<{ branch: BranchRecord; restaurant: RestaurantRecord }> {
    const pair = await restaurantRepository.findBranchWithRestaurant(branchId);
    if (!pair) throw BRANCH_NOT_FOUND();
    if (actor.role === "admin") return pair;
    const access = await accessTo(actor, pair.restaurant);
    if (access === "staff" && need === "own") throw OWNER_ONLY();
    if (access) return pair;
    throw BRANCH_NOT_FOUND();
}

/**
 * A branch a customer may order from, with its restaurant - open RIGHT NOW,
 * or, for an order placed ahead, open at the time it is wanted.
 *
 *  - an unlisted restaurant's branch does not exist for customers (404);
 *  - a branch paused by its owner, or closed at that time, is 409
 *    BRANCH_CLOSED - the basket is kept, and the customer can come back.
 */
export async function resolveOrderableBranch(
    branchId: string,
    at: Date = new Date()
): Promise<{ branch: BranchRecord; restaurant: RestaurantRecord }> {
    const pair = await restaurantRepository.findBranchWithRestaurant(branchId);
    if (!pair || !pair.restaurant.isActive) throw BRANCH_NOT_FOUND();

    const { timezone } = await getPlatformSettings();
    if (!pair.branch.isAcceptingOrders) {
        throw AppError.conflict(`${pair.restaurant.name} - ${pair.branch.name} is not taking orders right now`, "BRANCH_CLOSED");
    }
    if (!isOpenAt(pair.branch.openingHours ?? [], at, timezone)) {
        const when = at.getTime() - Date.now() > 60_000 ? "at the time you chose" : "right now";
        throw AppError.conflict(`${pair.restaurant.name} - ${pair.branch.name} is not open ${when}`, "BRANCH_CLOSED");
    }
    return pair;
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                     */
/* -------------------------------------------------------------------------- */

const slugBase = (name: string): string =>
    name
        .normalize("NFKD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 50) || "restaurant";

/** A unique slug for a name: `burger-house`, then `burger-house-2`, ... */
async function uniqueSlug(name: string, currentSlug?: string): Promise<string> {
    const base = slugBase(name);
    for (let n = 1; n <= 200; n += 1) {
        const candidate = n === 1 ? base : `${base}-${n}`;
        if (candidate === currentSlug || !(await restaurantRepository.slugExists(candidate))) return candidate;
    }
    return `${base}-${new Types.ObjectId().toHexString().slice(-6)}`;
}

async function assertOwnerIsVendor(ownerId: string): Promise<void> {
    const owner = await authRepository.findById(ownerId);
    if (!owner || owner.role !== "vendor") {
        throw new AppError("The owner must be an existing vendor account", 422, "OWNER_NOT_VENDOR", [
            { field: "ownerId", message: "Not a vendor account" },
        ]);
    }
}

async function assertZonesExist(zoneIds: string[]): Promise<void> {
    const unique = [...new Set(zoneIds)];
    if ((await deliveryRepository.countExisting(unique)) !== unique.length) {
        throw new AppError("One or more delivery zones do not exist", 422, "ZONE_NOT_FOUND", [
            { field: "servesZones", message: "Unknown zone id" },
        ]);
    }
}

const RESTAURANT_IMAGES = "restaurants/images";

async function storeImages(images: ImageUploads): Promise<{ logo?: ImageRef; cover?: ImageRef }> {
    const stored: { logo?: ImageRef; cover?: ImageRef } = {};
    try {
        if (images.logo) stored.logo = await uploadImage(images.logo.buffer, RESTAURANT_IMAGES);
        if (images.cover) stored.cover = await uploadImage(images.cover.buffer, RESTAURANT_IMAGES);
        return stored;
    } catch (error) {
        await destroyImage(stored.logo?.id);
        throw error;
    }
}

const discard = async (stored: { logo?: ImageRef; cover?: ImageRef }) => {
    await destroyImage(stored.logo?.id);
    await destroyImage(stored.cover?.id);
};

/** A branch as published, with its live open/closed state in the platform time zone. */
async function presentBranches(branches: BranchRecord[], restaurantActive: boolean): Promise<BranchResponse[]> {
    const { timezone } = await getPlatformSettings();
    const now = new Date();
    return branches.map((b) => toBranchResponse(b, { restaurantActive, timeZone: timezone, now }));
}

/* -------------------------------------------------------------------------- */
/* Public catalogue                                                            */
/* -------------------------------------------------------------------------- */

export function listCuisines(): {
    cuisines: string[];
    labels: Array<{ value: string; en: string; ar: string; group: CuisineGroupKey }>;
    groups: Array<{ key: CuisineGroupKey; en: string; ar: string; values: Cuisine[] }>;
} {
    return {
        cuisines: [...CUISINES],
        labels: CUISINES.map((value) => ({
            value,
            en: value.charAt(0).toUpperCase() + value.slice(1),
            ar: CUISINE_ARABIC[value].label,
            group: CUISINE_GROUP[value],
        })),
        groups: CUISINE_GROUPS.map((group) => ({
            ...group,
            values: CUISINES.filter((value) => CUISINE_GROUP[value] === group.key),
        })),
    };
}

/**
 * Listed restaurants, newest first, each with how many branches it has and
 * whether any of them can take an order right now.
 */
export async function listRestaurants(query: ListRestaurantsQuery): Promise<RestaurantListResponse> {
    const serving = query.zoneId ? await restaurantRepository.findRestaurantIdsServingZone(query.zoneId) : undefined;
    const page = await restaurantRepository.findPage({ ...query, isActive: true, ownerId: undefined }, serving);
    return { restaurants: await presentRestaurantCards(page.items), pagination: page.meta };
}

/**
 * Restaurant cards as every customer list shows them (browse, search,
 * favourites): with how many branches each has and whether any can take an
 * order right now.
 */
export async function presentRestaurantCards(restaurants: RestaurantRecord[]): Promise<RestaurantResponse[]> {
    if (restaurants.length === 0) return [];
    const branches = await restaurantRepository.findBranchesForMany(restaurants.map((r) => r._id));
    const { timezone } = await getPlatformSettings();
    const now = new Date();
    return restaurants.map((restaurant) => {
        const own = branches.filter((b) => String(b.restaurantId) === String(restaurant._id));
        return toRestaurantResponse(restaurant, {
            branchCount: own.length,
            isOpenNow: restaurant.isActive && own.some((b) => b.isAcceptingOrders && isOpenAt(b.openingHours ?? [], now, timezone)),
        });
    });
}

/** Where a dish is sold, for lists that mix dishes of many places (search, favourites). */
export interface ProductPlace {
    branchId: string;
    branchName: string;
    branchNameAr: string | null;
    restaurantId: string;
    restaurantName: string;
    restaurantNameAr: string | null;
    restaurantLogo: string | null;
    isOpenNow: boolean;
    canTakeOrders: boolean;
}

export async function placesOf(branchIds: string[]): Promise<Map<string, ProductPlace>> {
    const places = new Map<string, ProductPlace>();
    const unique = [...new Set(branchIds.map(String))];
    if (unique.length === 0) return places;
    const branches = await restaurantRepository.findBranchesByIds(unique);
    const restaurants = await restaurantRepository.findManyByIds([...new Set(branches.map((b) => String(b.restaurantId)))]);
    const byId = new Map(restaurants.map((r) => [String(r._id), r]));
    const { timezone } = await getPlatformSettings();
    const now = new Date();
    for (const branch of branches) {
        const restaurant = byId.get(String(branch.restaurantId));
        if (!restaurant) continue;
        const view = toBranchResponse(branch, { restaurantActive: restaurant.isActive, timeZone: timezone, now });
        places.set(String(branch._id), {
            branchId: String(branch._id),
            branchName: branch.name,
            branchNameAr: branch.nameAr ?? null,
            restaurantId: String(restaurant._id),
            restaurantName: restaurant.name,
            restaurantNameAr: restaurant.nameAr ?? null,
            restaurantLogo: restaurant.logo?.url ?? null,
            isOpenNow: view.isOpenNow,
            canTakeOrders: view.canTakeOrders,
        });
    }
    return places;
}

export async function getRestaurant(id: string): Promise<RestaurantDetailResponse> {
    const restaurant = await restaurantRepository.findActiveById(id);
    if (!restaurant) throw RESTAURANT_NOT_FOUND();
    const branches = await restaurantRepository.findBranchesFor(id);
    return { restaurant: toRestaurantResponse(restaurant), branches: await presentBranches(branches, true) };
}

export async function getBranch(branchId: string): Promise<BranchDetailResponse> {
    const pair = await restaurantRepository.findBranchWithRestaurant(branchId);
    if (!pair || !pair.restaurant.isActive) throw BRANCH_NOT_FOUND();
    const [branch] = await presentBranches([pair.branch], true);
    return { branch, restaurant: toRestaurantResponse(pair.restaurant) };
}

/* -------------------------------------------------------------------------- */
/* Management                                                                  */
/* -------------------------------------------------------------------------- */

export async function listManagedRestaurants(actor: Actor, query: ListRestaurantsQuery): Promise<RestaurantListResponse> {
    // A vendor sees the restaurants they own and the ones they staff, each marked with which.
    const reach = actor.role === "vendor" ? await vendorRestaurantIds(actor.id, "operate") : undefined;
    const page = await restaurantRepository.findPage(actor.role === "vendor" ? { ...query, ownerId: undefined } : query, reach);
    const branches = await restaurantRepository.findBranchesForMany(page.items.map((r) => r._id));
    return {
        restaurants: page.items.map((r) =>
            toRestaurantResponse(r, {
                forManagement: true,
                branchCount: branches.filter((b) => String(b.restaurantId) === String(r._id)).length,
                ...(actor.role === "vendor" ? { access: r.ownerId && String(r.ownerId) === actor.id ? ("owner" as const) : ("staff" as const) } : {}),
            })
        ),
        pagination: page.meta,
    };
}

export async function getManagedRestaurant(actor: Actor, id: string): Promise<RestaurantDetailResponse> {
    const restaurant = await restaurantInReach(actor, id, "operate");
    if (!restaurant) throw RESTAURANT_NOT_FOUND();
    const branches = await restaurantRepository.findBranchesFor(id);
    const access = await accessTo(actor, restaurant);
    return {
        restaurant: toRestaurantResponse(restaurant, { forManagement: true, ...(access ? { access } : {}) }),
        branches: await presentBranches(branches, restaurant.isActive),
    };
}

/** Administrators create restaurants and may assign an owning vendor at once. */
export async function createRestaurant(
    actor: Actor,
    input: CreateRestaurantInput,
    images: ImageUploads
): Promise<{ message: string; restaurant: RestaurantResponse }> {
    if (input.ownerId) await assertOwnerIsVendor(input.ownerId);

    const stored = await storeImages(images);
    try {
        const restaurant = await restaurantRepository.create({
            name: input.name,
            nameAr: arabicValue(input.nameAr),
            slug: await uniqueSlug(input.name),
            description: input.description,
            descriptionAr: arabicValue(input.descriptionAr),
            ...(input.highlights ? { highlights: input.highlights } : {}),
            cuisines: [...new Set(input.cuisines)],
            ownerId: input.ownerId,
            isActive: input.isActive ?? true,
            ...(input.commissionRate !== undefined && input.commissionRate !== null ? { commissionRate: input.commissionRate } : {}),
            ...stored,
            createdBy: actor.id,
        });
        await recordAudit(actor, "restaurant.create", "restaurant", String(restaurant._id), [
            "name",
            "cuisines",
            ...Object.keys(stored),
            ...(input.description !== undefined ? ["description"] : []),
            ...(input.isActive !== undefined ? ["isActive"] : []),
            ...(input.commissionRate !== undefined && input.commissionRate !== null ? ["commissionRate"] : []),
            ...(arabicValue(input.nameAr) ? ["nameAr"] : []),
            ...(arabicValue(input.descriptionAr) ? ["descriptionAr"] : []),
            ...(input.ownerId ? ["ownerId"] : []),
        ]);
        return { message: "Restaurant created", restaurant: toRestaurantResponse(restaurant, { forManagement: true }) };
    } catch (error) {
        await discard(stored);
        throw error;
    }
}

/**
 * Owners edit how their restaurant is presented; only an administrator moves
 * ownership or lists/unlists it. A vendor who sends `ownerId` or `isActive` is
 * refused rather than silently ignored, so a client bug is visible.
 */
export async function updateRestaurant(
    actor: Actor,
    id: string,
    input: UpdateRestaurantInput,
    images: ImageUploads
): Promise<{ message: string; restaurant: RestaurantResponse }> {
    if (actor.role === "vendor" && (input.ownerId !== undefined || input.isActive !== undefined || input.commissionRate !== undefined)) {
        throw AppError.forbidden("Only an administrator can change a restaurant's owner, listing or commission", "FORBIDDEN");
    }

    const existing = await restaurantInReach(actor, id, "own");
    if (!existing) throw RESTAURANT_NOT_FOUND();

    if (input.ownerId) await assertOwnerIsVendor(input.ownerId);

    const attributes: RestaurantUpdateAttributes = {};
    if (input.name !== undefined) {
        attributes.name = input.name;
        attributes.slug = await uniqueSlug(input.name, existing.slug);
    }
    if (input.description !== undefined) attributes.description = input.description;
    if (input.nameAr !== undefined) attributes.nameAr = arabicValue(input.nameAr);
    if (input.descriptionAr !== undefined) attributes.descriptionAr = arabicValue(input.descriptionAr);
    if (input.highlights !== undefined) attributes.highlights = input.highlights;
    if (input.cuisines !== undefined) attributes.cuisines = [...new Set(input.cuisines)];
    if (input.isActive !== undefined) attributes.isActive = input.isActive;
    if (input.commissionRate !== undefined) attributes.commissionRate = (input.commissionRate as unknown) === "" ? null : input.commissionRate;
    if (input.ownerId !== undefined) attributes.ownerId = input.ownerId === null ? null : new Types.ObjectId(input.ownerId);

    if (Object.keys(attributes).length === 0 && !images.logo && !images.cover) {
        throw new AppError("Validation failed", 422, "VALIDATION_ERROR", [
            { field: "body", message: "Supply at least one field to change, or a new logo/cover" },
        ]);
    }

    const stored = await storeImages(images);
    Object.assign(attributes, stored);

    let updated;
    try {
        updated = await restaurantRepository.updateById(id, attributes, ownerScope(actor));
    } catch (error) {
        await discard(stored);
        throw error;
    }
    if (!updated) {
        await discard(stored);
        throw RESTAURANT_NOT_FOUND();
    }

    if (stored.logo && existing.logo?.id && existing.logo.id !== stored.logo.id) await destroyImage(existing.logo.id);
    if (stored.cover && existing.cover?.id && existing.cover.id !== stored.cover.id) await destroyImage(existing.cover.id);

    // A staff member made owner is no longer staff of the same restaurant; the previous owner's open connections close.
    if (input.ownerId) await teamRepository.removeMember(id, input.ownerId);
    if (input.ownerId !== undefined && existing.ownerId && String(existing.ownerId) !== String(input.ownerId ?? "")) await disconnectUser(String(existing.ownerId));

    const fields = Object.keys(attributes).filter((k) => k !== "slug");
    await recordAudit(actor, "restaurant.update", "restaurant", id, fields);
    return { message: "Restaurant updated", restaurant: toRestaurantResponse(updated, { forManagement: true }) };
}

/** Refused while branches exist, the same rule Category applies to products. */
export async function deleteRestaurant(actor: Actor, id: string): Promise<{ message: string }> {
    const branches = await restaurantRepository.countBranches(id);
    if (branches > 0) {
        throw AppError.conflict(
            `Restaurant still has ${branches} branch${branches === 1 ? "" : "es"}; delete them first`,
            "RESTAURANT_HAS_BRANCHES"
        );
    }
    // Money still owed either way has to be settled first - a deleted restaurant cannot be paid or collected from.
    const key = new Types.ObjectId(id).toHexString();
    const balance = balancesOf(await financeRepository.allFor("restaurant", [key])).get(key);
    if (balance && balance.balance !== 0) {
        throw AppError.conflict(
            `This restaurant's balance is ${balance.balance} - settle it (Finance) before deleting the restaurant`,
            "RESTAURANT_HAS_BALANCE"
        );
    }
    const deleted = await restaurantRepository.deleteById(id);
    if (!deleted) throw RESTAURANT_NOT_FOUND();
    await destroyImage(deleted.logo?.id);
    await destroyImage(deleted.cover?.id);
    await sectionRepository.removeAllFor(id);
    await teamRepository.removeAllForRestaurant(id);
    await recordAudit(actor, "restaurant.delete", "restaurant", id);
    logger.info(`Restaurant ${id} deleted by ${actor.id}`);
    return { message: "Restaurant deleted" };
}

/* -------------------------------------------------------------------- Branch */

export async function createBranch(
    actor: Actor,
    restaurantId: string,
    input: CreateBranchInput
): Promise<{ message: string; branch: BranchResponse }> {
    const restaurant = await restaurantInReach(actor, restaurantId, "own");
    if (!restaurant) throw RESTAURANT_NOT_FOUND();

    const servesZones = [...new Set(input.servesZones ?? [])];
    await assertZonesExist(servesZones);

    const branch = await restaurantRepository.createBranch({
        restaurantId,
        name: input.name,
        nameAr: arabicValue(input.nameAr),
        address: input.address,
        phone: input.phone,
        openingHours: normaliseHours(input.openingHours ?? []),
        isAcceptingOrders: input.isAcceptingOrders ?? true,
        offersPickup: input.offersPickup ?? true,
        preparationMinutes: input.preparationMinutes ?? 20,
        servesZones,
    });
    await recordAudit(actor, "branch.create", "branch", String(branch._id), Object.keys(input));
    const [presented] = await presentBranches([branch], restaurant.isActive);
    return { message: "Branch created", branch: presented };
}

export async function updateBranch(
    actor: Actor,
    branchId: string,
    input: UpdateBranchInput
): Promise<{ message: string; branch: BranchResponse }> {
    const { restaurant } = await assertBranchManageable(actor, branchId);

    const attributes: BranchUpdateAttributes = {};
    if (input.name !== undefined) attributes.name = input.name;
    if (input.nameAr !== undefined) attributes.nameAr = arabicValue(input.nameAr);
    if (input.address !== undefined) attributes.address = input.address;
    if (input.phone !== undefined) attributes.phone = input.phone;
    if (input.isAcceptingOrders !== undefined) attributes.isAcceptingOrders = input.isAcceptingOrders;
    if (input.offersPickup !== undefined) attributes.offersPickup = input.offersPickup;
    if (input.preparationMinutes !== undefined) attributes.preparationMinutes = input.preparationMinutes;
    if (input.servesZones !== undefined) {
        const unique = [...new Set(input.servesZones)];
        await assertZonesExist(unique);
        attributes.servesZones = unique.map((z) => new Types.ObjectId(z));
    }

    const updated = await restaurantRepository.updateBranchById(branchId, attributes);
    if (!updated) throw BRANCH_NOT_FOUND();
    await recordAudit(actor, "branch.update", "branch", branchId, Object.keys(attributes));
    const [presented] = await presentBranches([updated], restaurant.isActive);
    return { message: "Branch updated", branch: presented };
}

/** Replaces the whole weekly schedule - an empty list means "no restriction". */
export async function setBranchHours(
    actor: Actor,
    branchId: string,
    openingHours: OpeningHoursEntry[]
): Promise<{ message: string; branch: BranchResponse }> {
    const { restaurant } = await assertBranchManageable(actor, branchId);
    const updated = await restaurantRepository.updateBranchById(branchId, { openingHours: normaliseHours(openingHours) });
    if (!updated) throw BRANCH_NOT_FOUND();
    await recordAudit(actor, "branch.hours.update", "branch", branchId, ["openingHours"]);
    const [presented] = await presentBranches([updated], restaurant.isActive);
    return { message: "Opening hours updated", branch: presented };
}

export async function deleteBranch(actor: Actor, branchId: string): Promise<{ message: string }> {
    await assertBranchManageable(actor, branchId, "own");
    const products = await restaurantRepository.countProductsInBranch(branchId);
    if (products > 0) {
        throw AppError.conflict(
            `Branch still has ${products} product${products === 1 ? "" : "s"} on its menu; remove them first`,
            "BRANCH_HAS_PRODUCTS"
        );
    }
    const deleted = await restaurantRepository.deleteBranchById(branchId);
    if (!deleted) throw BRANCH_NOT_FOUND();
    await recordAudit(actor, "branch.delete", "branch", branchId);
    return { message: "Branch deleted" };
}
