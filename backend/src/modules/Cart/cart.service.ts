import { Types } from "mongoose";
import { CartLineRecord, CartRecord, UserRef, cartRepository } from "./cart.repository";
import { BranchContext, PricedLine, branchContext, branchesOf, lineBranch, priceLines, selectionInput } from "./cart.pricing";
import {
    AddLineInput,
    CartDeliveryResponse,
    CartView,
    CartViewQuery,
    CheckoutBlocker,
    MAX_CART_LINES,
    MAX_GROUP_BRANCHES,
    MAX_LINE_QUANTITY,
    ReorderLine,
    ReorderSkip,
    UpdateLineInput,
} from "./cart.types";
import { productRepository } from "../Product/product.repository";
import { priceSelections, PricedSelection } from "../Product/selection";
import { restaurantRepository } from "../Restaurant/restaurant.repository";
import { quoteDelivery } from "../Delivery/delivery.service";
import { addressRepository } from "../Address/address.repository";
import { getPlatformSettings } from "../Settings/settings.service";
import { assertCouponRefUsable, assertCouponUsable } from "../Coupon/coupon.service";
import { couponRepository } from "../Coupon/coupon.repository";
import { AppError } from "../../common/errors/app-error";
import { computeTotals, discountFor, money } from "../../common/money/totals";

/**
 * The basket: one branch - or, when the customer adds to it from another, up
 * to three, one order each at checkout - lines with option picks, a coupon,
 * and a live view that prices everything as it stands now and lists what
 * stops a checkout. Prices are never stored here; the order freezes them.
 *
 * In a basket from several branches the coupon applies to ONE part: the
 * part of the restaurant it is limited to, or - for a platform-wide coupon -
 * the first branch's part.
 */

/** Which part of the basket a coupon applies to: its restaurant's, or the first. -1 when its restaurant is not in the basket. */
export function couponPart(contexts: Array<BranchContext | null>, couponRestaurantId: unknown): number {
    if (!couponRestaurantId) return 0;
    return contexts.findIndex((c) => c && String(c.restaurant._id) === String(couponRestaurantId));
}

/** Every line stamped with its branch, so the basket's first branch can change without moving any line. */
const stamped = (lines: CartLineRecord[], cart: { branchId?: unknown }): CartLineRecord[] =>
    lines.map((l) => (l.branchId || !cart.branchId ? l : { ...l, branchId: new Types.ObjectId(String(cart.branchId)) }));

const LINE_NOT_FOUND = () => AppError.notFound("That item is not in your basket", "CART_LINE_NOT_FOUND");

/** A checkout is running for this basket - edits wait until it finishes. */
function assertNotCheckingOut(cart: CartRecord): void {
    if (cart.checkoutLockedUntil && cart.checkoutLockedUntil.getTime() > Date.now()) {
        throw AppError.conflict("Your order is being placed - try again in a moment", "CHECKOUT_IN_PROGRESS");
    }
}

/** A product a customer can add right now, or 404 / 409. */
async function orderableProduct(productId: string) {
    const [product] = await productRepository.findManyByIds([productId]);
    const listed = product ? await restaurantRepository.findListedBranchIds() : [];
    if (!product || !product.available || !listed.includes(String(product.branchId))) {
        throw AppError.notFound("Product not found or unavailable", "PRODUCT_NOT_FOUND");
    }
    if (product.quantity <= 0) throw AppError.conflict(`${product.name} is sold out`, "OUT_OF_STOCK");
    return product;
}

/** Identity of a line: same product, same picks, same note -> same line. */
const lineKey = (priced: PricedSelection, note?: string) => `${priced.key}#${(note ?? "").trim().toLowerCase()}`;

const storedSelections = (priced: PricedSelection) =>
    priced.selections.map((s) => ({
        groupId: new Types.ObjectId(s.groupId),
        optionIds: s.options.map((o) => new Types.ObjectId(o.optionId)),
    }));

function assertStock(lines: CartLineRecord[], productId: string, available: number, name: string): void {
    const total = lines.filter((l) => String(l.productId) === productId).reduce((n, l) => n + l.quantity, 0);
    if (total > available) throw AppError.conflict(`Only ${available} left of ${name}`, "INSUFFICIENT_STOCK");
}

/* -------------------------------------------------------------------- view */

async function deliveryFor(
    branchId: string | undefined,
    userId: UserRef,
    query: CartViewQuery,
    afterDiscount: number
): Promise<CartDeliveryResponse | null> {
    if (!branchId || query.fulfillment === "pickup" || (!query.addressId && !query.zoneId)) return null;
    let zoneId = query.zoneId;
    if (query.addressId) {
        const address = await addressRepository.findOwned(String(userId), query.addressId);
        if (!address) throw AppError.notFound("Address not found", "ADDRESS_NOT_FOUND");
        zoneId = String(address.zoneId);
    }
    const { quote } = await quoteDelivery(branchId, zoneId!);
    return { ...quote, meetsMinimum: afterDiscount >= quote.minimumOrder };
}

/**
 * The cart page: every line priced now, the totals, optional delivery terms
 * for an address or zone, and every reason a checkout would be refused. A
 * basket from several branches is priced part by part (`cart.groups`): each
 * part has its own delivery terms and minimum, and the totals add them up.
 */
export async function buildView(cart: CartRecord, userId: UserRef, query: CartViewQuery = {}): Promise<CartView> {
    const settings = await getPlatformSettings();
    const when = query.scheduledFor ?? new Date();
    const branchIds = branchesOf(cart);
    // Open "now" means open when the food is wanted: at the chosen time for an order placed ahead.
    const [lines, contexts] = await Promise.all([priceLines(cart), Promise.all(branchIds.map((id) => branchContext(id, settings.timezone, when)))]);
    const blockers: CheckoutBlocker[] = [];
    const multi = branchIds.length > 1;
    const linesOf = (branchId: string) => lines.filter((l) => lineBranch(l.record, cart) === branchId);

    // A coupon counts only while it is still usable for this basket, and on
    // its LIVE terms - an administrator's correction reaches every basket.
    let coupon: { code: string; discountType: "percentage" | "fixed"; discountValue: number } | null = null;
    let couponAt = -1;
    if (cart.coupon) {
        try {
            const record = cart.coupon.couponId ? await couponRepository.findById(String(cart.coupon.couponId)) : await couponRepository.findActiveByCode(cart.coupon.code);
            couponAt = Math.max(0, couponPart(contexts, record?.restaurantId));
            const part = branchIds[couponAt] ? linesOf(branchIds[couponAt]) : lines;
            const live = await assertCouponRefUsable(cart.coupon, userId, computeTotals(part.filter((l) => l.priced).map((l) => l.response)).totalBefore, {
                restaurantId: contexts[couponAt] ? String(contexts[couponAt]!.restaurant._id) : undefined,
            });
            coupon = { code: live.code, discountType: live.discountType, discountValue: live.discountValue };
        } catch (error) {
            if (!(error instanceof AppError)) throw error;
            blockers.push({ code: "COUPON_NOT_USABLE", message: error.message });
            coupon = null;
            couponAt = -1;
        }
    }

    if (cart.items.length === 0) blockers.push({ code: "CART_EMPTY", message: "Your basket is empty" });
    if (lines.some((l) => !l.priced)) blockers.push({ code: "CART_NEEDS_ATTENTION", message: "Some items need your attention before you can order" });
    if (!settings.isAcceptingOrders) blockers.push({ code: "ORDERING_PAUSED", message: "Ordering is paused right now. Please try again later." });

    const groups = await Promise.all(
        branchIds.map(async (branchId, index) => {
            const context = contexts[index];
            const part = linesOf(branchId);
            const valid = part.filter((l) => l.priced).map((l) => l.response);
            const terms = index === couponAt ? coupon : null;
            const itemsOnly = computeTotals(valid, terms);
            const delivery = await deliveryFor(branchId, userId, query, money(itemsOnly.totalBefore - itemsOnly.discount));
            const totals = computeTotals(valid, terms, delivery?.served ? delivery.fee : 0);
            const name = context?.restaurant.name ?? "This restaurant";
            const tag = multi ? { branchId } : {};
            if (context && !context.summary.canTakeOrders) {
                blockers.push({ code: "BRANCH_CLOSED", message: `${name} is not taking orders ${query.scheduledFor ? "at the time you chose" : "right now"}`, ...tag });
            }
            if (context && query.fulfillment === "pickup" && context.branch.offersPickup === false) {
                blockers.push({ code: "PICKUP_NOT_AVAILABLE", message: `${name} - ${context.branch.name} does not offer pickup`, ...tag });
            }
            if (delivery && !delivery.served) blockers.push({ code: "ZONE_NOT_SERVED", message: `${name} does not deliver to ${delivery.zone.name}`, ...tag });
            if (delivery && delivery.served && !delivery.meetsMinimum) {
                const short = money(delivery.minimumOrder - (totals.totalBefore - totals.discount));
                blockers.push({ code: "BELOW_MINIMUM_ORDER", message: `Add ${short} more${multi ? ` from ${name}` : ""} to reach the ${delivery.minimumOrder} minimum for ${delivery.zone.name}`, ...tag });
            }
            return { branch: context?.summary ?? null, lineIds: part.map((l) => l.response.lineId), totals, delivery, couponApplies: index === couponAt };
        })
    );

    const sum = (pick: (t: (typeof groups)[number]["totals"]) => number) => money(groups.reduce((n, g) => n + pick(g.totals), 0));
    const totals = groups.length
        ? { totalBefore: sum((t) => t.totalBefore), discount: sum((t) => t.discount), deliveryFee: sum((t) => t.deliveryFee), tip: 0, totalPrice: sum((t) => t.totalPrice) }
        : computeTotals([]);

    return {
        cart: {
            _id: String(cart._id),
            branch: contexts[0]?.summary ?? null,
            items: lines.map((l) => l.response),
            itemCount: cart.items.reduce((n, l) => n + l.quantity, 0),
            coupon: coupon ?? (cart.coupon ? { code: cart.coupon.code, discountType: cart.coupon.discountType, discountValue: cart.coupon.discountValue } : null),
            updatedAt: cart.updatedAt.toISOString(),
            groups,
        },
        totals: { ...totals, currency: settings.currency },
        delivery: groups[0]?.delivery ?? null,
        canCheckout: blockers.length === 0,
        blockers,
    };
}

export async function getCart(userId: UserRef, query: CartViewQuery = {}): Promise<CartView> {
    return buildView(await cartRepository.loadForUser(userId), userId, query);
}

/* ------------------------------------------------------------------ writes */

/**
 * Adds a product with its picks. The same product with the same picks and
 * note merges into the existing line. A product from another branch is refused
 * with 409 CART_BRANCH_MISMATCH unless `replaceCart` says to start over, or
 * `addToGroup` says to order from both (up to 3 branches, one order each).
 */
export async function addLine(userId: UserRef, input: AddLineInput): Promise<CartView> {
    const product = await orderableProduct(input.productId);
    const priced = priceSelections(product, input.selections ?? []);
    const cart = await cartRepository.loadForUser(userId);
    assertNotCheckingOut(cart);

    let lines = stamped(cart.items, cart);
    let branchId = cart.branchId;
    const branches = branchesOf(cart);
    if (lines.length > 0 && !branches.includes(String(product.branchId))) {
        if (input.replaceCart) {
            lines = [];
        } else if (input.addToGroup) {
            if (branches.length >= MAX_GROUP_BRANCHES) {
                throw AppError.conflict(`A basket can hold items from at most ${MAX_GROUP_BRANCHES} restaurants`, "GROUP_FULL");
            }
        } else {
            const current = await restaurantRepository.findBranchWithRestaurant(String(branchId));
            const where = current ? `${current.restaurant.name} - ${current.branch.name}` : "another branch";
            throw new AppError(`Your basket has items from ${where}. Start a new basket to order from here, or add it as a separate order.`, 409, "CART_BRANCH_MISMATCH", [
                { field: "replaceCart", message: "Send replaceCart: true to empty the basket and add this item" },
                { field: "addToGroup", message: `Send addToGroup: true to keep the basket and order from both (up to ${MAX_GROUP_BRANCHES} restaurants, one order each)` },
            ]);
        }
    }
    // The first branch stays the basket's; a fresh basket takes the product's.
    branchId = lines.length > 0 && branchId ? branchId : product.branchId;

    const key = lineKey(priced, input.note);
    const existing = lines.find((l) => {
        try {
            return lineKey(priceSelections(product, selectionInput(l)), l.note) === key && String(l.productId) === String(product._id);
        } catch {
            return false;
        }
    });

    const next: CartLineRecord[] = existing
        ? lines.map((l) => (l === existing ? { ...l, quantity: l.quantity + input.quantity } : l))
        : [
              ...lines,
              {
                  lineId: new Types.ObjectId(),
                  productId: product._id,
                  branchId: product.branchId,
                  name: product.name,
                  quantity: input.quantity,
                  selections: storedSelections(priced),
                  ...(input.note?.trim() ? { note: input.note.trim() } : {}),
              },
          ];

    if (next.some((l) => l.quantity > MAX_LINE_QUANTITY)) {
        throw new AppError("Validation failed", 422, "VALIDATION_ERROR", [{ field: "quantity", message: `At most ${MAX_LINE_QUANTITY} of one item` }]);
    }
    if (next.length > MAX_CART_LINES) throw AppError.conflict(`A basket holds at most ${MAX_CART_LINES} different items`, "CART_FULL");
    assertStock(next, String(product._id), product.quantity, product.name);

    const updated = await cartRepository.update(userId, { items: next, branchId }, cart.revision);
    return buildView(updated, userId);
}

/**
 * Changes one line: its quantity (0 removes it), its picks, or its note (""
 * clears it). A change that makes it identical to another line merges the two.
 */
export async function updateLine(userId: UserRef, lineId: string, input: UpdateLineInput): Promise<CartView> {
    const cart = await cartRepository.loadForUser(userId);
    assertNotCheckingOut(cart);
    const line = cart.items.find((l) => String(l.lineId) === lineId);
    if (!line) throw LINE_NOT_FOUND();

    if (input.quantity === 0) return removeLine(userId, lineId);

    const [product] = await productRepository.findManyByIds([String(line.productId)]);
    if (!product || !product.available) {
        throw AppError.conflict(`${line.name} is no longer available - remove it from your basket`, "PRODUCT_UNAVAILABLE");
    }

    const note = input.note === undefined ? line.note : input.note.trim() || undefined;
    const priced = priceSelections(product, input.selections ?? selectionInput(line));
    const edited: CartLineRecord = {
        ...line,
        quantity: input.quantity ?? line.quantity,
        selections: storedSelections(priced),
        ...(note ? { note } : { note: undefined }),
    };

    const key = lineKey(priced, note);
    const twin = cart.items.find((l) => {
        if (l === line || String(l.productId) !== String(product._id)) return false;
        try {
            return lineKey(priceSelections(product, selectionInput(l)), l.note) === key;
        } catch {
            return false;
        }
    });

    const next = twin
        ? cart.items.filter((l) => l !== line).map((l) => (l === twin ? { ...l, quantity: l.quantity + edited.quantity } : l))
        : cart.items.map((l) => (l === line ? edited : l));

    if (next.some((l) => l.quantity > MAX_LINE_QUANTITY)) {
        throw new AppError("Validation failed", 422, "VALIDATION_ERROR", [{ field: "quantity", message: `At most ${MAX_LINE_QUANTITY} of one item` }]);
    }
    assertStock(next, String(product._id), product.quantity, product.name);

    return buildView(await cartRepository.update(userId, { items: next }, cart.revision), userId);
}

export async function removeLine(userId: UserRef, lineId: string): Promise<CartView> {
    const cart = await cartRepository.loadForUser(userId);
    assertNotCheckingOut(cart);
    if (!cart.items.some((l) => String(l.lineId) === lineId)) throw LINE_NOT_FOUND();
    const next = stamped(cart.items, cart).filter((l) => String(l.lineId) !== lineId);
    // The first branch's last line gone: the next branch becomes the basket's first.
    const first = next.find((l) => String(l.branchId) === String(cart.branchId)) ?? next[0];
    const branchId = next.length === 0 ? null : first.branchId ?? cart.branchId ?? null;
    const updated = await cartRepository.update(userId, { items: next, branchId: branchId as Types.ObjectId | null }, cart.revision);
    return buildView(updated, userId);
}

export async function clearCart(userId: UserRef): Promise<CartView> {
    const cart = await cartRepository.loadForUser(userId);
    assertNotCheckingOut(cart);
    return buildView(await cartRepository.update(userId, { items: [], branchId: null, coupon: null }, cart.revision), userId);
}

/**
 * Attaches a coupon after checking it against this basket and this customer.
 * Nothing is consumed: a redemption is taken only when the order is placed.
 */
export async function applyCoupon(userId: UserRef, code: string): Promise<CartView & { message: string }> {
    const cart = await cartRepository.loadForUser(userId);
    assertNotCheckingOut(cart);
    if (cart.items.length === 0) throw AppError.badRequest("Cart is empty", "CART_EMPTY");

    const lines: PricedLine[] = await priceLines(cart);
    const timezone = (await getPlatformSettings()).timezone;
    const branchIds = branchesOf(cart);
    const contexts = await Promise.all(branchIds.map((id) => branchContext(id, timezone)));
    // In a basket from several branches the coupon applies to its restaurant's part (or the first).
    const found = await couponRepository.findActiveByCode(code);
    const at = couponPart(contexts, found?.restaurantId);
    const part = at >= 0 && branchIds[at] ? lines.filter((l) => lineBranch(l.record, cart) === branchIds[at]) : lines;
    const { totalBefore } = computeTotals(part.filter((l) => l.priced).map((l) => l.response));
    const context = contexts[Math.max(0, at)] ?? null;
    const coupon = await assertCouponUsable(code, userId, totalBefore, { restaurantId: at >= 0 && context ? String(context.restaurant._id) : "none" });

    const updated = await cartRepository.update(
        userId,
        { coupon: { couponId: coupon._id, code: coupon.code, discountType: coupon.discountType, discountValue: coupon.discountValue } },
        cart.revision
    );
    const view = await buildView(updated, userId);
    const saved = view.totals.discount || discountFor(view.totals.totalBefore, coupon);
    return { message: `Coupon applied - you save ${saved}`, ...view };
}

export async function removeCoupon(userId: UserRef): Promise<CartView> {
    const cart = await cartRepository.loadForUser(userId);
    assertNotCheckingOut(cart);
    return buildView(await cartRepository.update(userId, { coupon: null }, cart.revision), userId);
}

/* ----------------------------------------------------------------- reorder */

/**
 * Fills the basket with a past order's lines, as they can be ordered now:
 * current prices, the same picks where they still exist, and what is left in
 * stock. Lines that cannot come back are listed in `skipped` with a reason;
 * a line cut down to the stock left is added and listed too. A basket that
 * already holds something is replaced only when `replaceCart` says so, and a
 * replaced basket starts without a coupon.
 */
export async function refillFromOrder(
    userId: UserRef,
    order: { branchId: string; restaurantName: string; lines: ReorderLine[] },
    replaceCart: boolean
): Promise<CartView & { message: string; added: number; skipped: ReorderSkip[] }> {
    const cart = await cartRepository.loadForUser(userId);
    assertNotCheckingOut(cart);
    if (cart.items.length > 0 && !replaceCart) {
        throw new AppError("Your basket already has items. Replace them with this order?", 409, "CART_NOT_EMPTY", [
            { field: "replaceCart", message: "Send replaceCart: true to empty the basket and reorder" },
        ]);
    }
    if (!(await restaurantRepository.findListedBranchIds()).includes(order.branchId)) {
        throw AppError.conflict(`${order.restaurantName} is not taking orders on the app any more`, "RESTAURANT_UNAVAILABLE");
    }

    const products = new Map((await productRepository.findManyByIds([...new Set(order.lines.map((l) => l.productId))])).map((p) => [String(p._id), p]));
    const skipped: ReorderSkip[] = [];
    const skip = (line: ReorderLine, reason: ReorderSkip["reason"], message: string) => skipped.push({ productId: line.productId, name: line.name, reason, message });

    const next: CartLineRecord[] = [];
    const keys = new Map<string, CartLineRecord>();
    const taken = new Map<string, number>();
    for (const line of order.lines) {
        const product = products.get(line.productId);
        if (!product || String(product.branchId) !== order.branchId) {
            skip(line, "PRODUCT_REMOVED", `${line.name} is no longer on the menu`);
            continue;
        }
        if (!product.available) {
            skip(line, "UNAVAILABLE", `${product.name} is not available right now`);
            continue;
        }
        let priced: PricedSelection;
        try {
            priced = priceSelections(product, line.selections);
        } catch (error) {
            if (!(error instanceof AppError)) throw error;
            skip(line, "OPTIONS_CHANGED", `${product.name}: ${error.message}`);
            continue;
        }
        const key = lineKey(priced, line.note);
        const twin = keys.get(key);
        const left = product.quantity - (taken.get(String(product._id)) ?? 0);
        if (left <= 0) {
            skip(line, "OUT_OF_STOCK", `${product.name} is sold out`);
            continue;
        }
        // Two identical lines of the past order become one basket line, which holds at most MAX_LINE_QUANTITY.
        const quantity = Math.min(line.quantity, left, MAX_LINE_QUANTITY - (twin?.quantity ?? 0));
        if (quantity <= 0) {
            skip(line, "QUANTITY_REDUCED", `At most ${MAX_LINE_QUANTITY} of ${product.name} fit in one line`);
            continue;
        }
        if (quantity < line.quantity) skip(line, "QUANTITY_REDUCED", `Only ${quantity} of ${product.name} could be added`);
        taken.set(String(product._id), (taken.get(String(product._id)) ?? 0) + quantity);

        if (twin) {
            twin.quantity += quantity;
            continue;
        }
        const record: CartLineRecord = {
            lineId: new Types.ObjectId(),
            productId: product._id,
            branchId: product.branchId,
            name: product.name,
            quantity,
            selections: storedSelections(priced),
            ...(line.note?.trim() ? { note: line.note.trim() } : {}),
        };
        keys.set(key, record);
        next.push(record);
    }

    if (next.length === 0) {
        throw new AppError("Nothing from this order can be ordered right now", 409, "NOTHING_TO_REORDER", skipped.map((s) => ({ field: s.productId, message: s.message })));
    }

    const updated = await cartRepository.update(
        userId,
        { items: next.slice(0, MAX_CART_LINES), branchId: new Types.ObjectId(order.branchId), ...(cart.items.length || cart.coupon ? { coupon: null } : {}) },
        cart.revision
    );
    const added = next.slice(0, MAX_CART_LINES).reduce((n, l) => n + l.quantity, 0);
    return {
        message: skipped.length ? `Added ${added} item${added === 1 ? "" : "s"} - some could not be added` : `Added ${added} item${added === 1 ? "" : "s"} to your basket`,
        ...(await buildView(updated, userId)),
        added,
        skipped,
    };
}
