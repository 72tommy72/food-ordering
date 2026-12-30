import { Types } from "mongoose";
import { CUISINES, CUISINE_ARABIC, CUISINE_GROUP, CUISINE_GROUPS, Cuisine } from "../Restaurant/restaurant.types";
import { foldArabic, hasArabic } from "../../common/i18n/arabic";
import { restaurantRepository } from "../Restaurant/restaurant.repository";
import { placesOf, presentRestaurantCards } from "../Restaurant/restaurant.service";
import { productRepository } from "../Product/product.repository";
import { toProductResponseList } from "../Product/product.mapper";
import { categoryRepository } from "../Category/category.repository";
import { normaliseQuery, prefixPattern, textCondition, vocabularyMatches } from "./search.query";
import { deliveryRepository } from "../Delivery/delivery.repository";
import {
    SearchAllResponse,
    SearchPageQuery,
    SearchPageResponse,
    SearchRestaurantCard,
    SearchProductsQuery,
    SearchProductsResponse,
    SearchRestaurantsQuery,
    SearchRestaurantsResponse,
    Suggestion,
    SuggestResponse,
} from "./search.types";

/**
 * Search over what a customer can order: LISTED restaurants and the products
 * on their menus. Matching rules live in `search.query.ts` (every term, any
 * order, case-insensitive substring, singular/plural forms, cuisine names);
 * this file only decides WHICH fields each kind is matched on and in which
 * order results come back - best rated first, then by name.
 */

const ALL_PREVIEW = { restaurants: 5, products: 10 };
const SUGGESTIONS = { restaurants: 4, products: 4, cuisines: 3 };

/** Name or description, OR a cuisine the query names exactly ("burger" -> burgers). */
type Condition = Record<string, unknown>;

/** Every text field is searched in both languages. */
const TEXT_FIELDS = ["name", "nameAr", "description", "descriptionAr"] as const;
const NAME_FIELDS = ["name", "nameAr"] as const;

/**
 * The cuisines a query names: an English label exactly ("burger" -> burgers),
 * or an Arabic label or alias anywhere in it ("عايز بيتزا" -> pizza).
 */
export function cuisinesNamed(q: string): Cuisine[] {
    const english = vocabularyMatches(q, CUISINES) as Cuisine[];
    if (!hasArabic(q)) return english;
    const typed = foldArabic(q);
    const arabic = CUISINES.filter((c) => [CUISINE_ARABIC[c].label, ...CUISINE_ARABIC[c].aliases].some((word) => typed.includes(foldArabic(word))));
    return [...new Set([...english, ...arabic])];
}

const restaurantCondition = (q: string): Condition => {
    const text = textCondition(q, TEXT_FIELDS) as unknown as Condition;
    const cuisines = cuisinesNamed(q);
    return cuisines.length ? { $or: [text, { cuisines: { $in: cuisines } }] } : text;
};

/** Name or description, OR a category whose name matches ("desserts" finds every dessert). */
const productCondition = async (q: string): Promise<Condition> => {
    const text = textCondition(q, TEXT_FIELDS) as unknown as Condition;
    const categories = await categoryRepository.findIdsMatching(textCondition(q, NAME_FIELDS) as unknown as Condition);
    if (categories.length === 0) return text;
    return { $or: [text, { category: { $in: categories.map((id) => new Types.ObjectId(id)) } }] };
};

async function reachFor(branchId?: string): Promise<string[]> {
    const listed = await restaurantRepository.findListedBranchIds();
    return branchId ? listed.filter((id) => id === branchId) : listed;
}

export async function searchRestaurants(query: SearchRestaurantsQuery): Promise<SearchRestaurantsResponse> {
    const page = await restaurantRepository.search(restaurantCondition(query.q), query);
    return {
        query: normaliseQuery(query.q),
        restaurants: await presentRestaurantCards(page.items),
        pagination: page.meta,
    };
}

export async function searchProducts(query: SearchProductsQuery): Promise<SearchProductsResponse> {
    const page = await productRepository.search(await productCondition(query.q), await reachFor(query.branchId), query);
    const places = await placesOf(page.items.map((p) => String(p.branchId)));
    return {
        query: normaliseQuery(query.q),
        products: toProductResponseList(page.items).map((p) => ({ ...p, place: places.get(p.branchId) ?? null })),
        pagination: page.meta,
    };
}

/** Average dish price (platform currency) up to which a restaurant is level 1 (budget) and level 2 (mid-range); above is 3. */
const BUDGET_LEVELS = { budget: 100, mid: 200 };
/** Travel time assumed when the customer has not picked a delivery zone. */
const DEFAULT_TRAVEL_MINUTES = 30;
const PAGE_LIMITS = { restaurants: 30, products: 60, scan: 200 };

interface PlaceFacts {
    priceLevel: 1 | 2 | 3 | null;
    /** Typical minutes from order to door: the slowest branch's prep plus the zone's travel time. */
    typical: number;
    delivery: SearchRestaurantCard["delivery"];
}

/**
 * The combined search page: matching restaurants and dishes, refined by cuisine,
 * budget level and delivery time, ordered by `sort`, with the counts and cuisine
 * checklist the page needs. The catalogue is small, so matches are gathered once
 * (up to PAGE_LIMITS.scan of each kind) and refined in memory rather than with
 * a query per filter combination.
 */
export async function searchPage(query: SearchPageQuery): Promise<SearchPageResponse> {
    const { q } = query;
    const sort = query.sort ?? "relevance";
    const [restaurantPage, productPage] = await Promise.all([
        restaurantRepository.search(restaurantCondition(q), { page: 1, limit: PAGE_LIMITS.scan }),
        productRepository.search(await productCondition(q), await reachFor(), { page: 1, limit: PAGE_LIMITS.scan }),
    ]);
    const places = await placesOf(productPage.items.map((p) => String(p.branchId)));
    const matched = new Map(restaurantPage.items.map((r) => [String(r._id), r]));
    const missing = [...new Set([...places.values()].map((pl) => pl.restaurantId))].filter((id) => !matched.has(id));
    const dishRestaurants = new Map((await restaurantRepository.findManyByIds(missing)).map((r) => [String(r._id), r]));

    // Facts about every restaurant involved: price level, delivery time, fee.
    const everyId = [...matched.keys(), ...dishRestaurants.keys()];
    const branches = await restaurantRepository.findBranchesForMany(everyId);
    const zone = query.zoneId ? await deliveryRepository.findById(query.zoneId) : null;
    const averages = await productRepository.averagePriceByBranch(branches.map((b) => String(b._id)));
    const facts = new Map<string, PlaceFacts>();
    for (const id of everyId) {
        const own = branches.filter((b) => String(b.restaurantId) === id);
        const serving = zone ? own.filter((b) => b.servesZones.some((z) => String(z) === String(zone._id))) : own;
        const prices = own.map((b) => averages.get(String(b._id))).filter((v): v is number => typeof v === "number");
        const average = prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : null;
        const travel = zone ? zone.etaMinutes : DEFAULT_TRAVEL_MINUTES;
        const prep = serving.length ? serving.map((b) => b.preparationMinutes) : own.map((b) => b.preparationMinutes);
        const fastest = prep.length ? Math.min(...prep) + travel : travel;
        const slowest = prep.length ? Math.max(...prep) + travel : travel;
        facts.set(id, {
            priceLevel: average === null ? null : average <= BUDGET_LEVELS.budget ? 1 : average <= BUDGET_LEVELS.mid ? 2 : 3,
            typical: slowest,
            delivery: zone && serving.length ? { fee: zone.fee, minMinutes: fastest, maxMinutes: slowest > fastest ? slowest : fastest + 10 } : null,
        });
    }

    const wanted = query.cuisines?.length ? new Set(query.cuisines) : null;
    // A food type and a kitchen narrow together (italian AND pizza), which is how
    // the catalogue's two dropdowns combine; picking only one dimension still
    // matches every restaurant that carries it.
    const keep = (restaurantId: string, cuisines: string[]): boolean => {
        const f = facts.get(restaurantId);
        if (wanted && ![...wanted].every((c) => cuisines.includes(c))) return false;
        if (query.budget && f?.priceLevel !== query.budget) return false;
        if (query.maxMinutes && (f?.typical ?? Infinity) > query.maxMinutes) return false;
        return true;
    };
    const minutesOf = (id: string) => facts.get(id)?.typical ?? Infinity;

    // The cuisine facets count every matching restaurant, before any refinement, so the
    // lists do not shrink as the customer narrows down.
    const tally = new Map<string, number>();
    for (const r of restaurantPage.items) for (const c of r.cuisines ?? []) tally.set(c, (tally.get(c) ?? 0) + 1);
    const facetValues = [...tally.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([cuisine, count]) => ({
            cuisine,
            nameAr: CUISINE_ARABIC[cuisine as Cuisine]?.label ?? cuisine,
            count,
            group: CUISINE_GROUP[cuisine as Cuisine] ?? "dish",
        }));

    let restaurants = restaurantPage.items.filter((r) => keep(String(r._id), r.cuisines ?? []));
    if (sort === "fastest") restaurants = [...restaurants].sort((a, b) => minutesOf(String(a._id)) - minutesOf(String(b._id)));
    if (sort === "cheapest") restaurants = [...restaurants].sort((a, b) => (facts.get(String(a._id))?.priceLevel ?? 9) - (facts.get(String(b._id))?.priceLevel ?? 9));
    // "relevance" and "rating" both come back best rated first, which is how the repository orders them.
    const cards = (await presentRestaurantCards(restaurants.slice(0, PAGE_LIMITS.restaurants))).map<SearchRestaurantCard>((card) => ({
        ...card,
        delivery: facts.get(card._id)?.delivery ?? null,
        zoneName: zone?.name ?? null,
        priceLevel: facts.get(card._id)?.priceLevel ?? null,
    }));

    const cuisineOf = (restaurantId: string) => (matched.get(restaurantId) ?? dishRestaurants.get(restaurantId))?.cuisines ?? [];
    let dishes = toProductResponseList(productPage.items)
        .map((p) => ({ ...p, place: places.get(p.branchId) ?? null }))
        .filter((p) => p.place && keep(p.place.restaurantId, cuisineOf(p.place.restaurantId)));
    if (sort === "cheapest") dishes = [...dishes].sort((a, b) => a.price - b.price);
    if (sort === "rating") dishes = [...dishes].sort((a, b) => b.rating.average - a.rating.average);
    if (sort === "fastest") dishes = [...dishes].sort((a, b) => minutesOf(a.place!.restaurantId) - minutesOf(b.place!.restaurantId));

    return {
        query: normaliseQuery(q),
        cuisines: cuisinesNamed(q),
        restaurants: cards,
        products: dishes.slice(0, PAGE_LIMITS.products),
        counts: { restaurants: restaurantPage.meta.total, products: productPage.meta.total },
        facets: {
            cuisines: facetValues,
            groups: CUISINE_GROUPS.map((group) => ({ ...group, values: facetValues.filter((f) => f.group === group.key) })),
        },
    };
}

export async function searchAll(q: string): Promise<SearchAllResponse> {
    const [restaurants, products] = await Promise.all([
        searchRestaurants({ q, page: 1, limit: ALL_PREVIEW.restaurants }),
        searchProducts({ q, page: 1, limit: ALL_PREVIEW.products }),
    ]);
    return {
        query: normaliseQuery(q),
        cuisines: cuisinesNamed(q),
        restaurants: restaurants.restaurants,
        products: products.products,
    };
}

/**
 * Type-ahead: names that START with what was typed - restaurants, then menu
 * items (one per distinct name), then cuisines.
 */
export async function suggest(q: string): Promise<SuggestResponse> {
    const prefix = prefixPattern(q);
    const [restaurants, products] = await Promise.all([
        restaurantRepository.search({ $or: [{ name: prefix }, { nameAr: prefix }] }, { page: 1, limit: SUGGESTIONS.restaurants }),
        productRepository.search({ $or: [{ name: prefix }, { nameAr: prefix }] }, await reachFor(), { page: 1, limit: SUGGESTIONS.products * 3 }),
    ]);

    const suggestions: Suggestion[] = restaurants.items.map((r) => ({ type: "restaurant", _id: String(r._id), name: r.name, nameAr: r.nameAr ?? null }));

    const seen = new Set<string>();
    for (const p of products.items) {
        const key = p.name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        suggestions.push({ type: "product", _id: String(p._id), name: p.name, nameAr: p.nameAr ?? null, branchId: String(p.branchId) });
        if (seen.size === SUGGESTIONS.products) break;
    }

    const typed = normaliseQuery(q).toLowerCase();
    const folded = foldArabic(typed);
    const startsLike = (c: Cuisine) =>
        hasArabic(typed) ? [CUISINE_ARABIC[c].label, ...CUISINE_ARABIC[c].aliases].some((w) => foldArabic(w).startsWith(folded)) : c.startsWith(typed);
    for (const cuisine of CUISINES.filter(startsLike).slice(0, SUGGESTIONS.cuisines)) {
        suggestions.push({ type: "cuisine", name: cuisine, nameAr: CUISINE_ARABIC[cuisine].label });
    }
    return { query: normaliseQuery(q), suggestions };
}
