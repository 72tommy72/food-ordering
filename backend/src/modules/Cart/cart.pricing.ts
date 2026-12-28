import { CartLineRecord, CartRecord } from "./cart.repository";
import { CartBranchResponse, CartLineResponse, LineIssue } from "./cart.types";
import { ProductRecord, productRepository } from "../Product/product.repository";
import { PricedSelection, priceSelections } from "../Product/selection";
import { BranchRecord, RestaurantRecord, restaurantRepository } from "../Restaurant/restaurant.repository";
import { isOpenAt } from "../Restaurant/opening-hours";
import { AppError } from "../../common/errors/app-error";
import { money } from "../../common/money/totals";

/**
 * Prices a basket as it stands NOW, line by line, and says which lines cannot
 * be ordered and why. Shared by the cart page and by checkout, so the customer
 * is shown exactly the terms they will be charged.
 *
 * A line that cannot be priced is not an error: it is reported with an `issue`
 * and left out of the totals (audit F-CQ1 - a deleted product used to turn the
 * whole cart into a 500). Checkout refuses a basket with any issue.
 */

export interface PricedLine {
    record: CartLineRecord;
    product: ProductRecord | null;
    priced: PricedSelection | null;
    response: CartLineResponse;
}

export interface BranchContext {
    branch: BranchRecord;
    restaurant: RestaurantRecord;
    summary: CartBranchResponse;
}

const issue = (code: LineIssue["code"], message: string): LineIssue => ({ code, message });

/** The selections a line stores, in the shape `priceSelections` reads. */
export const selectionInput = (line: CartLineRecord) =>
    line.selections.map((s) => ({ groupId: String(s.groupId), optionIds: s.optionIds.map(String) }));

/** The branch a line is from: its own, or - for a line written before baskets held several - the basket's. */
export const lineBranch = (line: { branchId?: unknown }, cart: { branchId?: unknown }): string => String(line.branchId ?? cart.branchId ?? "");

/** The basket's branches, in the order they were added (the first is `cart.branchId`). */
export function branchesOf(cart: Pick<CartRecord, "items" | "branchId">): string[] {
    const ids: string[] = [];
    if (cart.branchId && cart.items.some((l) => lineBranch(l, cart) === String(cart.branchId))) ids.push(String(cart.branchId));
    for (const line of cart.items) {
        const id = lineBranch(line, cart);
        if (id && !ids.includes(id)) ids.push(id);
    }
    return ids;
}

/** The part of a basket from one branch, as a basket of its own. */
export function partOf<T extends Pick<CartRecord, "items" | "branchId">>(cart: T, branchId: string): T {
    return { ...cart, branchId: branchId as unknown as T["branchId"], items: cart.items.filter((l) => lineBranch(l, cart) === branchId).map((l) => ({ ...l, branchId: l.branchId ?? cart.branchId })) };
}

/**
 * Prices every line at today's terms. `held` is stock already set aside for
 * these lines (an order being changed holds what it was placed with), which
 * counts as available to them.
 */
export async function priceLines(cart: Pick<CartRecord, "items" | "branchId">, held: Map<string, number> = new Map()): Promise<PricedLine[]> {
    const products = await productRepository.findManyByIds([...new Set(cart.items.map((l) => String(l.productId)))]);
    const byId = new Map(products.map((p) => [String(p._id), p]));

    const lines: PricedLine[] = cart.items.map((record) => {
        const product = byId.get(String(record.productId)) ?? null;
        const base: CartLineResponse = {
            lineId: String(record.lineId),
            productId: String(record.productId),
            name: product?.name ?? record.name,
            nameAr: product?.nameAr ?? null,
            image: product?.image?.url ?? null,
            chefPick: product?.chefPick === true,
            quantity: record.quantity,
            basePrice: product ? product.price : null,
            unitPrice: 0,
            lineTotal: 0,
            selections: [],
            ...(record.note ? { note: record.note } : {}),
        };

        if (!product || String(product.branchId) !== lineBranch(record, cart)) {
            return { record, product: null, priced: null, response: { ...base, issue: issue("PRODUCT_REMOVED", `${record.name} is no longer on the menu`) } };
        }
        if (!product.available) {
            return { record, product, priced: null, response: { ...base, issue: issue("UNAVAILABLE", `${product.name} is not available right now`) } };
        }
        if (product.quantity + (held.get(String(product._id)) ?? 0) <= 0) {
            return { record, product, priced: null, response: { ...base, issue: issue("OUT_OF_STOCK", `${product.name} is sold out`) } };
        }

        let priced: PricedSelection;
        try {
            priced = priceSelections(product, selectionInput(record));
        } catch (error) {
            if (error instanceof AppError) {
                return { record, product, priced: null, response: { ...base, issue: issue("OPTIONS_CHANGED", error.message) } };
            }
            throw error;
        }
        return {
            record,
            product,
            priced,
            response: {
                ...base,
                unitPrice: priced.unitPrice,
                lineTotal: money(priced.unitPrice * record.quantity),
                selections: priced.selections,
            },
        };
    });

    // Stock is per product, across every line of it: two lines of the same
    // burger with different extras draw on the same shelf.
    const wanted = new Map<string, number>();
    for (const line of lines) {
        if (line.priced) wanted.set(String(line.record.productId), (wanted.get(String(line.record.productId)) ?? 0) + line.record.quantity);
    }
    for (const line of lines) {
        if (!line.priced || !line.product) continue;
        const total = wanted.get(String(line.record.productId)) ?? 0;
        const available = line.product.quantity + (held.get(String(line.record.productId)) ?? 0);
        if (total > available) {
            line.priced = null;
            line.response = {
                ...line.response,
                unitPrice: 0,
                lineTotal: 0,
                issue: issue("INSUFFICIENT_STOCK", `Only ${available} left of ${line.product.name}`),
            };
        }
    }
    return lines;
}

/** The basket's branch with its live state, or null for an empty basket. */
export async function branchContext(branchId: unknown, timeZone: string, now = new Date()): Promise<BranchContext | null> {
    if (!branchId) return null;
    const pair = await restaurantRepository.findBranchWithRestaurant(String(branchId));
    if (!pair) return null;
    const { branch, restaurant } = pair;
    const isOpenNow = isOpenAt(branch.openingHours ?? [], now, timeZone);
    return {
        branch,
        restaurant,
        summary: {
            _id: String(branch._id),
            name: branch.name,
            nameAr: branch.nameAr ?? null,
            restaurantId: String(restaurant._id),
            restaurantName: restaurant.name,
            restaurantNameAr: restaurant.nameAr ?? null,
            restaurantLogo: restaurant.logo?.url ?? null,
            isOpenNow,
            canTakeOrders: restaurant.isActive && branch.isAcceptingOrders && isOpenNow,
            preparationMinutes: branch.preparationMinutes,
        },
    };
}
