import type { PaginationMeta, PaginationParams } from "../../common/http/pagination";

/**
 * The cuisines a restaurant can be listed under. A closed vocabulary, so the
 * filter is a menu rather than free text and search can match a cuisine by its
 * exact name (see `vocabularyMatches`). Plural where the dish is countable,
 * which is how customers type them: "burgers", "desserts".
 */
export const CUISINES = [
    "pizza",
    "burgers",
    "chicken",
    "grill",
    "seafood",
    "sushi",
    "asian",
    "italian",
    "egyptian",
    "lebanese",
    "syrian",
    "indian",
    "mexican",
    "sandwiches",
    "breakfast",
    "healthy",
    "desserts",
    "bakery",
    "coffee",
    "juices",
] as const;
export type Cuisine = (typeof CUISINES)[number];

/**
 * The two things a customer actually browses by, kept apart so one row of
 * filters never mixes them: what the food is (`dish`) and where the kitchen
 * comes from (`cuisine`).
 */
export const CUISINE_GROUPS = [
    { key: "dish", en: "Food type", ar: "نوع الأكل" },
    { key: "cuisine", en: "Cuisine", ar: "المطبخ" },
] as const;
export type CuisineGroupKey = (typeof CUISINE_GROUPS)[number]["key"];

/** Which of the two dimensions each value belongs to. */
export const CUISINE_GROUP: Record<Cuisine, CuisineGroupKey> = {
    pizza: "dish",
    burgers: "dish",
    chicken: "dish",
    grill: "dish",
    seafood: "dish",
    sushi: "dish",
    sandwiches: "dish",
    breakfast: "dish",
    healthy: "dish",
    desserts: "dish",
    bakery: "dish",
    coffee: "dish",
    juices: "dish",
    asian: "cuisine",
    italian: "cuisine",
    egyptian: "cuisine",
    lebanese: "cuisine",
    syrian: "cuisine",
    indian: "cuisine",
    mexican: "cuisine",
};

/**
 * How each cuisine is shown in Arabic, and the other words an Arabic search
 * may use for it ("دجاج" as well as "فراخ"). Search matches a cuisine when one
 * of these appears in what was typed.
 */
export const CUISINE_ARABIC: Record<Cuisine, { label: string; aliases: string[] }> = {
    pizza: { label: "بيتزا", aliases: [] },
    burgers: { label: "برجر", aliases: ["برغر"] },
    chicken: { label: "فراخ", aliases: ["دجاج", "فرايد"] },
    grill: { label: "مشويات", aliases: ["مشوي", "كباب"] },
    seafood: { label: "مأكولات بحرية", aliases: ["سمك", "أسماك", "سي فود"] },
    sushi: { label: "سوشي", aliases: [] },
    asian: { label: "آسيوي", aliases: ["صيني"] },
    italian: { label: "إيطالي", aliases: ["باستا"] },
    egyptian: { label: "مصري", aliases: ["كشري", "فول", "طعمية"] },
    lebanese: { label: "لبناني", aliases: [] },
    syrian: { label: "سوري", aliases: ["شاورما"] },
    indian: { label: "هندي", aliases: [] },
    mexican: { label: "مكسيكي", aliases: [] },
    sandwiches: { label: "سندوتشات", aliases: ["سندوتش", "ساندويتش"] },
    breakfast: { label: "فطار", aliases: ["فطور", "إفطار"] },
    healthy: { label: "أكل صحي", aliases: ["صحي", "دايت"] },
    desserts: { label: "حلويات", aliases: ["حلو", "تورتة"] },
    bakery: { label: "مخبوزات", aliases: ["مخبز", "فطير"] },
    coffee: { label: "قهوة", aliases: ["كافيه", "كوفي"] },
    juices: { label: "عصائر", aliases: ["عصير"] },
};

/** A street address as a branch stores it. */
export interface AddressInput {
    line1: string;
    line1Ar?: string;
    areaAr?: string;
    cityAr?: string;
    area?: string;
    city: string;
    /** The pin on a map. */
    location?: { lat: number; lng: number };
}

/**
 * One opening window on one weekday (0 = Sunday ... 6 = Saturday), in the
 * platform time zone. `close` earlier than `open` means the window runs past
 * midnight into the next day. A day may have several windows (split shifts).
 */
export interface OpeningHoursEntry {
    day: number;
    open: string;
    close: string;
}

export interface ImageRef {
    url: string;
    id: string;
}

/** A line of the restaurant's "standards" panel on its page ("100% Halal Certified" - "Australian Wagyu beef"). */
export interface RestaurantHighlight {
    /** A Material Symbols icon name; the page falls back to a check mark. */
    icon?: string;
    title: string;
    titleAr?: string | null;
    text?: string;
    textAr?: string | null;
}

export const MAX_HIGHLIGHTS = 6;

/* ------------------------------------------------------------------ inputs */

export interface CreateRestaurantInput {
    name: string;
    nameAr?: string | null;
    description?: string;
    descriptionAr?: string | null;
    highlights?: RestaurantHighlight[];
    cuisines: Cuisine[];
    ownerId?: string;
    isActive?: boolean;
    commissionRate?: number | null;
}

/** Vendors may change the first three; `ownerId`, `isActive` and `commissionRate` are the administrator's. */
export interface UpdateRestaurantInput {
    name?: string;
    /** "" or null clears it - the same for every Arabic field. */
    nameAr?: string | null;
    description?: string;
    descriptionAr?: string | null;
    highlights?: RestaurantHighlight[];
    cuisines?: Cuisine[];
    ownerId?: string | null;
    isActive?: boolean;
    commissionRate?: number | null;
}

export interface CreateBranchInput {
    name: string;
    nameAr?: string | null;
    address: AddressInput;
    phone: string;
    openingHours?: OpeningHoursEntry[];
    isAcceptingOrders?: boolean;
    offersPickup?: boolean;
    preparationMinutes?: number;
    servesZones?: string[];
}

export type UpdateBranchInput = Partial<Omit<CreateBranchInput, "openingHours">>;

export const RESTAURANT_SORTS = ["newest", "rating", "name"] as const;
export type RestaurantSort = (typeof RESTAURANT_SORTS)[number];

export interface ListRestaurantsQuery extends PaginationParams {
    cuisine?: Cuisine;
    /**
     * Several cuisines at once; a restaurant has to carry all of them. That is
     * what lets a food type and a kitchen combine ("pizza" + "italian").
     */
    cuisines?: Cuisine[];
    /** Only restaurants with a branch delivering into this zone. */
    zoneId?: string;
    sort?: RestaurantSort;
    isActive?: boolean;
    ownerId?: string;
    q?: string;
}

/* ------------------------------------------------------- persistence-facing */

export interface RestaurantCreateAttributes {
    name: string;
    nameAr?: string | null;
    slug: string;
    description?: string;
    descriptionAr?: string | null;
    highlights?: RestaurantHighlight[];
    cuisines: Cuisine[];
    ownerId?: string;
    isActive: boolean;
    commissionRate?: number | null;
    logo?: ImageRef;
    cover?: ImageRef;
    createdBy: string;
}

export interface RestaurantUpdateAttributes {
    name?: string;
    nameAr?: string | null;
    slug?: string;
    description?: string;
    descriptionAr?: string | null;
    highlights?: RestaurantHighlight[];
    cuisines?: Cuisine[];
    ownerId?: import("mongoose").Types.ObjectId | null;
    isActive?: boolean;
    commissionRate?: number | null;
    logo?: ImageRef;
    cover?: ImageRef;
}

export interface BranchCreateAttributes {
    restaurantId: string;
    name: string;
    nameAr?: string | null;
    address: AddressInput;
    phone: string;
    openingHours: OpeningHoursEntry[];
    isAcceptingOrders: boolean;
    offersPickup: boolean;
    preparationMinutes: number;
    servesZones: string[];
}

export interface BranchUpdateAttributes {
    name?: string;
    nameAr?: string | null;
    address?: AddressInput;
    phone?: string;
    isAcceptingOrders?: boolean;
    offersPickup?: boolean;
    preparationMinutes?: number;
    servesZones?: import("mongoose").Types.ObjectId[];
}

/* ---------------------------------------------------------------- outputs */

export interface RestaurantResponse {
    _id: string;
    name: string;
    nameAr: string | null;
    slug: string;
    description?: string;
    descriptionAr: string | null;
    /** The "standards" lines shown on the restaurant page (empty when none were written). */
    highlights: RestaurantHighlight[];
    logo: ImageRef | null;
    cover: ImageRef | null;
    cuisines: Cuisine[];
    isActive: boolean;
    /** Folded from the reviews of its dishes. */
    rating: { average: number; count: number };
    /** Folded from customers' ratings of their orders (the service). */
    /** `stars`: how many 1- to 5-star ratings (index 0 = one star); null on ratings given before it was kept. */
    serviceRating: { average: number; count: number; stars: number[] | null };
    /** Only on management responses (the owner and administrators). */
    ownerId?: string | null;
    /** Only on management responses: this restaurant's own rate, or null for the platform default. Not shown to staff. */
    commissionRate?: number | null;
    /** Only on a vendor's management responses: whether they own this restaurant or are on its staff. */
    access?: "owner" | "staff";
    /** Public list only: how many branches, and whether any can take an order now. */
    branchCount?: number;
    isOpenNow?: boolean;
    createdAt: string;
    updatedAt: string;
}

export interface BranchResponse {
    _id: string;
    restaurantId: string;
    name: string;
    nameAr: string | null;
    address: AddressInput;
    phone: string;
    openingHours: OpeningHoursEntry[];
    isAcceptingOrders: boolean;
    offersPickup: boolean;
    preparationMinutes: number;
    servesZones: string[];
    /** Inside an opening window right now (platform time zone). */
    isOpenNow: boolean;
    /** Open now AND accepting orders AND the restaurant is listed. */
    canTakeOrders: boolean;
    createdAt: string;
    updatedAt: string;
}

export interface RestaurantListResponse {
    restaurants: RestaurantResponse[];
    pagination: PaginationMeta;
}

export interface RestaurantDetailResponse {
    restaurant: RestaurantResponse;
    branches: BranchResponse[];
}

export interface BranchDetailResponse {
    branch: BranchResponse;
    restaurant: RestaurantResponse;
}
