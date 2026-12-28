import type { FavoriteKind } from "./favorite.model";
import type { RestaurantResponse } from "../Restaurant/restaurant.types";
import type { ProductResponse } from "../Product/product.types";

export type { FavoriteKind };

/** How many hearts one account may keep, across both kinds. */
export const MAX_FAVORITES = 200;

export interface FavoriteTarget {
    kind: FavoriteKind;
    id: string;
}

export interface FavoritesResponse {
    restaurants: RestaurantResponse[];
    products: ProductResponse[];
}

export interface FavoriteIdsResponse {
    restaurants: string[];
    products: string[];
}
