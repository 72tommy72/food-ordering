import type { PaginationMeta, PaginationParams } from "../../common/http/pagination";
import type { CuisineGroupKey, RestaurantResponse } from "../Restaurant/restaurant.types";
import type { ProductResponse } from "../Product/product.types";

export interface SearchQuery {
    q: string;
}

export const SEARCH_SORTS = ["relevance", "rating", "fastest", "cheapest"] as const;
export type SearchSort = (typeof SEARCH_SORTS)[number];

/** The combined search page's refinements; every one is optional. */
export interface SearchFilters {
    /**
     * Keep restaurants (and their dishes) that carry ALL of these cuisines, so a
     * food type and a kitchen narrow together (italian + pizza -> Italian pizza)
     * exactly as the catalogue's two dropdowns do.
     */
    cuisines?: string[];
    /** 1 = budget, 2 = mid-range, 3 = premium (see BUDGET_LEVELS in search.service). */
    budget?: 1 | 2 | 3;
    /** Keep places that deliver (prep + travel into `zoneId`) within this many minutes. */
    maxMinutes?: number;
    /** The customer's delivery zone: gives each card its fee and delivery time. */
    zoneId?: string;
    sort?: SearchSort;
}

export type SearchPageQuery = SearchQuery & SearchFilters;

/** A restaurant card with what the search page shows beside it. */
export type SearchRestaurantCard = RestaurantResponse & {
    /** Fee and time to the customer's zone; null when no zone was given or the restaurant does not serve it. */
    delivery: { fee: number; minMinutes: number; maxMinutes: number } | null;
    zoneName: string | null;
    /** 1 to 3 from the average dish price; null for a restaurant with no dishes. */
    priceLevel: 1 | 2 | 3 | null;
};

/** One cuisine of the matching restaurants, and how many carry it. */
export interface SearchFacetValue {
    cuisine: string;
    nameAr: string;
    count: number;
    /** Which of the two dimensions it belongs to - what the food is, or the kitchen it comes from. */
    group: CuisineGroupKey;
}

/** One sidebar dropdown: a dimension, and the values of it the results offer. */
export interface SearchFacetGroup {
    key: CuisineGroupKey;
    en: string;
    ar: string;
    values: SearchFacetValue[];
}

export interface SearchPageResponse {
    query: string;
    cuisines: string[];
    restaurants: SearchRestaurantCard[];
    products: ProductResponse[];
    /** How many matched in total (before the cuisine / budget / time refinements). */
    counts: { restaurants: number; products: number };
    /**
     * The cuisines of the matching restaurants and how many each has - the sidebar's
     * filters. `groups` is the same values split into the two dimensions the catalogue
     * browses by (food type, cuisine); `cuisines` stays flat, newest-last compatibility.
     */
    facets: { cuisines: SearchFacetValue[]; groups: SearchFacetGroup[] };
}

export interface SearchRestaurantsQuery extends PaginationParams {
    q: string;
}

export interface SearchProductsQuery extends PaginationParams {
    q: string;
    /** Search one branch's menu only. */
    branchId?: string;
}

/** The combined search page: a few of each, and the cuisines the query names. */
export interface SearchAllResponse {
    query: string;
    cuisines: string[];
    restaurants: RestaurantResponse[];
    products: ProductResponse[];
}

export interface SearchRestaurantsResponse {
    query: string;
    restaurants: RestaurantResponse[];
    pagination: PaginationMeta;
}

export interface SearchProductsResponse {
    query: string;
    products: ProductResponse[];
    pagination: PaginationMeta;
}

export type Suggestion =
    | { type: "restaurant"; _id: string; name: string; nameAr: string | null }
    | { type: "product"; _id: string; name: string; nameAr: string | null; branchId: string }
    | { type: "cuisine"; name: string; nameAr: string };

export interface SuggestResponse {
    query: string;
    suggestions: Suggestion[];
}
