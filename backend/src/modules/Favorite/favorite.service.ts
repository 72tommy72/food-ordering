import { favoriteRepository } from "./favorite.repository";
import { FavoriteIdsResponse, FavoriteKind, FavoriteTarget, FavoritesResponse, MAX_FAVORITES } from "./favorite.types";
import { restaurantRepository } from "../Restaurant/restaurant.repository";
import { placesOf, presentRestaurantCards } from "../Restaurant/restaurant.service";
import { productRepository } from "../Product/product.repository";
import { toProductResponse } from "../Product/product.mapper";
import { AppError } from "../../common/errors/app-error";

/**
 * A customer's hearts on restaurants and menu items.
 *
 * Adding and removing are idempotent (PUT / DELETE on the same path), so a
 * double tap or a retried request never errors. Only something a customer can
 * currently see may be added; something that later disappears (deleted, or its
 * restaurant unlisted) silently drops out of the list rather than breaking it.
 */

const notFound = (kind: FavoriteKind) =>
    kind === "restaurant"
        ? AppError.notFound("Restaurant not found", "RESTAURANT_NOT_FOUND")
        : AppError.notFound("Product not found", "PRODUCT_NOT_FOUND");

async function assertVisible({ kind, id }: FavoriteTarget): Promise<void> {
    if (kind === "restaurant") {
        if (!(await restaurantRepository.findActiveById(id))) throw notFound(kind);
        return;
    }
    const [product] = await productRepository.findManyByIds([id]);
    const listed = await restaurantRepository.findListedBranchIds();
    if (!product || !product.available || !listed.includes(String(product.branchId))) throw notFound(kind);
}

export async function listFavorites(userId: string, kind?: FavoriteKind): Promise<FavoritesResponse> {
    const all = await favoriteRepository.listFor(userId, kind);
    const restaurantIds = all.filter((f) => f.kind === "restaurant").map((f) => String(f.targetId));
    const productIds = all.filter((f) => f.kind === "product").map((f) => String(f.targetId));

    const [restaurants, products, listed] = await Promise.all([
        restaurantRepository.findManyByIds(restaurantIds),
        productRepository.findManyByIds(productIds),
        productIds.length ? restaurantRepository.findListedBranchIds() : Promise.resolve([] as string[]),
    ]);

    // Keep the hearts' order (newest first), drop what is no longer visible.
    const restaurantById = new Map(restaurants.filter((r) => r.isActive).map((r) => [String(r._id), r]));
    const listedSet = new Set(listed);
    const productById = new Map(
        products.filter((p) => p.available && listedSet.has(String(p.branchId))).map((p) => [String(p._id), p])
    );

    const cards = await presentRestaurantCards(restaurantIds.flatMap((id) => (restaurantById.has(id) ? [restaurantById.get(id)!] : [])));
    const visibleProducts = productIds.flatMap((id) => (productById.has(id) ? [productById.get(id)!] : []));
    const places = await placesOf(visibleProducts.map((p) => String(p.branchId)));
    return {
        restaurants: cards,
        products: visibleProducts.map((p) => {
            const view = toProductResponse(p);
            return { ...view, place: places.get(view.branchId) ?? null };
        }),
    };
}

/** Just the ids - what a client needs to draw filled hearts on a list. */
export async function listFavoriteIds(userId: string): Promise<FavoriteIdsResponse> {
    const all = await favoriteRepository.listFor(userId);
    return {
        restaurants: all.filter((f) => f.kind === "restaurant").map((f) => String(f.targetId)),
        products: all.filter((f) => f.kind === "product").map((f) => String(f.targetId)),
    };
}

export async function addFavorite(userId: string, target: FavoriteTarget): Promise<{ message: string; favorite: FavoriteTarget & { isFavorite: true } }> {
    await assertVisible(target);
    if (!(await favoriteRepository.exists(userId, target.kind, target.id))) {
        if ((await favoriteRepository.countFor(userId)) >= MAX_FAVORITES) {
            throw AppError.conflict(`You can keep up to ${MAX_FAVORITES} favourites; remove one first`, "FAVORITES_LIMIT_REACHED");
        }
        await favoriteRepository.add(userId, target.kind, target.id);
    }
    return { message: "Added to favourites", favorite: { ...target, isFavorite: true } };
}

export async function removeFavorite(userId: string, target: FavoriteTarget): Promise<{ message: string; favorite: FavoriteTarget & { isFavorite: false } }> {
    await favoriteRepository.remove(userId, target.kind, target.id);
    return { message: "Removed from favourites", favorite: { ...target, isFavorite: false } };
}
