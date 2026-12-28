import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import { financeRepository, LedgerRecord } from "./finance.repository";
import { deliveryEntries, LedgerDraft, LedgerParty } from "./finance.split";
import { BalanceFigure, balancesOf, outstandingOf, summariseSettled, totalsOf } from "./finance.fold";
import {
    BalanceResponse,
    BalancesQuery,
    DateRange,
    DriverBalanceResponse,
    FinanceSummaryResponse,
    LedgerEntryResponse,
    MovementInput,
    MovementKind,
    RestaurantBalanceResponse,
    StatementQuery,
    StatementResponse,
} from "./finance.types";
import { orderRepository, OrderRecord } from "../Order/order.repository";
import { orderNumberOf } from "../Order/order.mapper";
import { restaurantRepository } from "../Restaurant/restaurant.repository";
import { restaurantInReach } from "../Restaurant/restaurant.service";
import { authRepository } from "../Auth/auth.repository";
import { driverRepository } from "../Driver/driver.repository";
import { getPlatformSettings } from "../Settings/settings.service";
import { recordAudit } from "../Audit/audit.service";
import { notifyUser } from "../Notification/notification.service";
import { financeMessages } from "../Notification/notification.messages";
import { AppError } from "../../common/errors/app-error";
import { Actor } from "../../common/types/actor";
import { money } from "../../common/money/totals";
import logger from "../../utils/logger";

/**
 * The money between the platform and its restaurants and drivers.
 *
 * Every delivered order is booked into a ledger (see finance.split.ts for the
 * entries); administrators record the payouts they send and the cash they
 * receive; a party's balance is the sum of its entries. Positive: the platform
 * owes the party ("payable"). Negative: the party owes the platform
 * ("receivable") - typically cash a driver or a restaurant took at the door.
 */

const DAY = 86_400_000;
const MAX_RANGE_DAYS = 366;
const RECONCILE_BATCH = 200;

/** One spelling for an id: the ledger keys and folds compare ids as lower-case hex. */
const canonical = (id: string): string => new Types.ObjectId(id).toHexString();

const RESTAURANT_NOT_FOUND = () => AppError.notFound("Restaurant not found", "RESTAURANT_NOT_FOUND");
const DRIVER_NOT_FOUND = () => AppError.notFound("Driver not found", "DRIVER_NOT_FOUND");

/* --------------------------------------------------------------- booking */

/** When the order was handed over - the date its entries carry. */
function deliveredAt(order: OrderRecord): Date {
    const handed = order.timeline?.find((t) => t.status === "delivered")?.at;
    return order.delivery?.deliveredAt ?? handed ?? order.updatedAt ?? new Date();
}

/**
 * A driver is the one who collected only if the order actually went out with
 * them; an order the restaurant handed over itself is the restaurant's cash.
 */
const carriedByDriver = (order: OrderRecord): boolean =>
    order.fulfillment !== "pickup" && !!order.delivery?.driverId && (order.timeline ?? []).some((t) => t.status === "out_for_delivery");

function entriesFor(order: OrderRecord): LedgerDraft[] {
    if (!order.commission) return [];
    const afterTip = afterTipEntry(order);
    return [...deliveryEntries({ ...order, commission: order.commission, delivery: carriedByDriver(order) ? order.delivery ?? null : null }), ...(afterTip ? [afterTip] : [])];
}

/** A tip paid after delivery: to the driver who carried the order, or to the restaurant that handed it over itself. */
function afterTipEntry(order: OrderRecord): LedgerDraft | null {
    if (order.afterTip?.status !== "paid" || order.afterTip.amount <= 0) return null;
    const id = String(order._id);
    return carriedByDriver(order) && order.delivery
        ? { party: "driver", partyId: String(order.delivery.driverId), orderId: id, type: "tip", amount: order.afterTip.amount, key: `${id}:driver:after-tip`, note: "Tip after delivery" }
        : { party: "restaurant", partyId: String(order.restaurantId), orderId: id, type: "tip", amount: order.afterTip.amount, key: `${id}:restaurant:after-tip`, note: "Tip after delivery" };
}

/**
 * Books a tip paid after delivery, and answers who received it (a driver's
 * or a restaurant owner's account id) so they can be told. Never throws: the
 * customer has paid; a failed write is picked up by the next reconciliation.
 */
export async function recordAfterTip(order: OrderRecord): Promise<{ party: "driver" | "restaurant"; partyId: string } | null> {
    const entry = afterTipEntry(order);
    if (!entry) return null;
    try {
        await financeRepository.book([entry], order.currency, { at: order.afterTip?.paidAt ?? new Date() });
    } catch (error) {
        logger.error(`The tip after delivery on order ${order._id} was not booked - run POST /finance/reconcile: ${(error as Error).message}`);
    }
    return { party: entry.party, partyId: entry.partyId };
}

/**
 * Books a delivered order into the ledger. Called right after the order moves
 * to delivered, and NEVER throws: the delivery has happened, and a ledger
 * write that fails is logged and picked up by the next reconciliation. An
 * order without a commission split (imported from the single-restaurant
 * version) is not booked.
 */
export async function recordDelivery(order: OrderRecord): Promise<void> {
    try {
        const drafts = entriesFor(order);
        if (drafts.length === 0) return;
        await financeRepository.book(drafts, order.currency, { at: deliveredAt(order) });
    } catch (error) {
        logger.error(`Ledger booking for order ${order._id} failed - run POST /finance/reconcile: ${(error as Error).message}`);
    }
}

/**
 * Books every delivered order whose entries are missing - after a crash
 * between the delivery and the booking, say. Safe to run at any time: an entry
 * already booked is never booked again.
 */
export async function reconcile(actor: Actor): Promise<{ message: string; ordersChecked: number; entriesBooked: number }> {
    let ordersChecked = 0;
    let entriesBooked = 0;
    let after: OrderRecord["_id"] | null = null;
    for (;;) {
        const batch = await orderRepository.findSettledBatch(after, RECONCILE_BATCH);
        if (batch.length === 0) break;
        ordersChecked += batch.length;
        after = batch[batch.length - 1]._id;

        const planned = batch.map((order) => ({ order, drafts: entriesFor(order) }));
        const booked = await financeRepository.existingKeys(planned.flatMap((p) => p.drafts.map((d) => d.key)));
        for (const { order, drafts } of planned) {
            const missing = drafts.filter((d) => !booked.has(d.key));
            if (missing.length) entriesBooked += await financeRepository.book(missing, order.currency, { at: deliveredAt(order) });
        }
        if (batch.length < RECONCILE_BATCH) break;
    }
    await recordAudit(actor, "finance.reconcile", "finance", "ledger");
    if (entriesBooked) logger.info(`Ledger reconciliation booked ${entriesBooked} missing entries over ${ordersChecked} delivered orders`);
    return { message: entriesBooked ? `Booked ${entriesBooked} missing entries` : "The ledger is up to date", ordersChecked, entriesBooked };
}

/* -------------------------------------------------------------- balances */

const ZERO: BalanceFigure = {
    earnings: 0,
    cashCollected: 0,
    tips: 0,
    deliveryPay: 0,
    adjustments: 0,
    payouts: 0,
    collections: 0,
    net: 0,
    entries: 0,
    balance: 0,
    status: "settled",
    lastEntryAt: null,
};

const toBalance = (f: BalanceFigure): BalanceResponse => ({
    balance: f.balance,
    status: f.status,
    earnings: f.earnings,
    cashCollected: f.cashCollected,
    tips: f.tips,
    deliveryPay: f.deliveryPay,
    adjustments: f.adjustments,
    payouts: f.payouts,
    collections: f.collections,
    entries: f.entries,
    lastEntryAt: f.lastEntryAt ? f.lastEntryAt.toISOString() : null,
});

/** Biggest amounts first, whichever way they are owed. */
const byExposure = <T extends { balance: number; name: string }>(a: T, b: T) => Math.abs(b.balance) - Math.abs(a.balance) || a.name.localeCompare(b.name);

async function balanceOf(party: LedgerParty, partyId: string): Promise<BalanceFigure> {
    return balancesOf(await financeRepository.allFor(party, [partyId])).get(partyId) ?? ZERO;
}

/**
 * Administrators: every restaurant with ledger history. Vendors: each
 * restaurant they own, with or without history.
 */
export async function restaurantBalances(
    actor: Actor,
    query: BalancesQuery
): Promise<{ currency: string; restaurants: RestaurantBalanceResponse[]; outstanding: { payable: number; receivable: number } }> {
    const owned = actor.role === "vendor" ? await restaurantRepository.findOwnedBy(actor.id) : null;
    const entries = await financeRepository.allFor("restaurant", owned ? owned.map((r) => String(r._id)) : undefined);
    const balances = balancesOf(entries);
    const restaurants = owned ?? (await restaurantRepository.findManyByIds([...balances.keys()]));
    const names = new Map(restaurants.map((r) => [String(r._id), r.name]));
    const ids = owned ? owned.map((r) => String(r._id)) : [...balances.keys()];

    const rows = ids
        .map((id) => ({ restaurantId: id, name: names.get(id) ?? "Deleted restaurant", ...toBalance(balances.get(id) ?? ZERO) }))
        .filter((row) => !query.status || row.status === query.status)
        .sort(byExposure);
    return { currency: (await getPlatformSettings()).currency, restaurants: rows, outstanding: outstandingOf(rows) };
}

export async function driverBalances(
    query: BalancesQuery
): Promise<{ currency: string; drivers: DriverBalanceResponse[]; outstanding: { payable: number; receivable: number } }> {
    const balances = balancesOf(await financeRepository.allFor("driver"));
    const users = await authRepository.findManyByIds([...balances.keys()]);
    const names = new Map(users.map((u) => [String(u._id), u.userName]));
    const rows = [...balances.entries()]
        .map(([id, figure]) => ({ driverId: id, name: names.get(id) ?? "Deleted account", ...toBalance(figure) }))
        .filter((row) => !query.status || row.status === query.status)
        .sort(byExposure);
    return { currency: (await getPlatformSettings()).currency, drivers: rows, outstanding: outstandingOf(rows) };
}

/* ------------------------------------------------------------- statements */

const toEntry = (e: LedgerRecord): LedgerEntryResponse => ({
    _id: String(e._id),
    type: e.type,
    amount: e.amount,
    currency: e.currency,
    orderId: e.orderId ? String(e.orderId) : null,
    orderNumber: e.orderId ? orderNumberOf(e.orderId) : null,
    reference: e.reference ?? null,
    note: e.note ?? null,
    at: e.at.toISOString(),
});

function assertRange(range: DateRange): void {
    if (range.from && range.to && range.from > range.to) throw AppError.badRequest("`from` must be before `to`", "INVALID_RANGE");
}

async function statement(party: LedgerParty, partyId: string, name: string, query: StatementQuery): Promise<StatementResponse> {
    assertRange(query);
    const [all, page, settings] = await Promise.all([
        financeRepository.allFor(party, [partyId]),
        financeRepository.pageFor(party, partyId, query, { page: query.page, limit: query.limit }),
        getPlatformSettings(),
    ]);
    const figure = balancesOf(all).get(partyId) ?? ZERO;
    const inRange = all.filter((e) => (!query.from || e.at >= query.from) && (!query.to || e.at <= query.to));
    return {
        party: { type: party, _id: partyId, name },
        currency: settings.currency,
        balance: figure.balance,
        status: figure.status,
        range: { from: query.from?.toISOString() ?? null, to: query.to?.toISOString() ?? null },
        totals: totalsOf(inRange),
        entries: page.items.map(toEntry),
        pagination: page.meta,
    };
}

/** An administrator, or the vendor who owns the restaurant; anyone else is told it does not exist. */
export async function restaurantStatement(actor: Actor, id: string, query: StatementQuery): Promise<StatementResponse> {
    const restaurantId = canonical(id);
    // Staff of the restaurant are refused (OWNER_ONLY): money is the owner's.
    const restaurant = await restaurantInReach(actor, restaurantId, "own");
    if (!restaurant) {
        // A deleted restaurant's history stays readable to administrators.
        if (actor.role !== "admin" || (await balanceOf("restaurant", restaurantId)).entries === 0) throw RESTAURANT_NOT_FOUND();
    }
    return statement("restaurant", restaurantId, restaurant?.name ?? "Deleted restaurant", query);
}

export async function driverStatement(actor: Actor, driverId: string, query: StatementQuery): Promise<StatementResponse> {
    const id = canonical(actor.role === "driver" ? actor.id : driverId);
    const user = await authRepository.findById(id);
    if (actor.role !== "driver" && user?.role !== "driver" && (await balanceOf("driver", id)).entries === 0) throw DRIVER_NOT_FOUND();
    return statement("driver", id, user?.userName ?? "Deleted account", query);
}

/* ---------------------------------------------------- payouts & collections */

interface Party {
    name: string;
    nameAr?: string | null;
    /** Who is told about the payment, if anyone. */
    notify: string | null;
}

async function resolveParty(party: LedgerParty, partyId: string): Promise<Party> {
    if (party === "restaurant") {
        const restaurant = await restaurantRepository.findById(partyId);
        if (!restaurant) {
            // A deleted restaurant with ledger history can still be settled.
            if ((await balanceOf("restaurant", partyId)).entries > 0) return { name: "Deleted restaurant", notify: null };
            throw RESTAURANT_NOT_FOUND();
        }
        return { name: restaurant.name, nameAr: restaurant.nameAr ?? null, notify: restaurant.ownerId ? String(restaurant.ownerId) : null };
    }
    const profile = await driverRepository.findByUserId(partyId);
    const user = profile ? await authRepository.findById(partyId) : null;
    if (!profile || !user) throw DRIVER_NOT_FOUND();
    return { name: user.userName, notify: partyId };
}

const overdraws = (kind: MovementKind, balance: number) => (kind === "payout" ? balance < 0 : balance > 0);

/**
 * Records money that changed hands outside the platform: a PAYOUT the
 * platform sent a restaurant or a driver (their balance goes down), or a
 * COLLECTION - cash a driver or a restaurant handed in (what they owe goes
 * down). Neither may overshoot: a payout is at most what the party is owed,
 * a collection at most what they owe. A bank reference can be recorded once
 * per party, so a double submit cannot book the same transfer twice.
 */
export async function recordMovement(
    actor: Actor,
    party: LedgerParty,
    id: string,
    kind: MovementKind,
    input: MovementInput
): Promise<{ message: string; entry: LedgerEntryResponse; balance: BalanceResponse }> {
    const partyId = canonical(id);
    const who = await resolveParty(party, partyId);
    const amount = money(input.amount);
    const before = await balanceOf(party, partyId);
    const room = kind === "payout" ? before.balance : -before.balance;
    if (amount > room) {
        throw AppError.conflict(
            room > 0
                ? `${who.name} ${kind === "payout" ? "is owed" : "owes"} ${room} - a ${kind} cannot be larger`
                : kind === "payout"
                  ? `Nothing is owed to ${who.name} right now`
                  : `${who.name} owes nothing right now`,
            "AMOUNT_EXCEEDS_BALANCE"
        );
    }

    const reference = input.reference?.trim() || undefined;
    const note = input.note?.trim() || undefined;
    // One reference per party, whichever way the money went.
    const key = reference ? `ref:${party}:${partyId}:${reference.toLowerCase()}` : `${kind}:${randomUUID()}`;
    const duplicate = () => AppError.conflict(`Reference "${reference}" is already recorded for ${who.name}`, "DUPLICATE_REFERENCE");
    if (reference && (await financeRepository.findByKey(key))) throw duplicate();

    const settings = await getPlatformSettings();
    const written = await financeRepository.book(
        [{ party, partyId, type: kind, amount: kind === "payout" ? -amount : amount, key, ...(note ? { note } : {}) }],
        settings.currency,
        { createdBy: actor.id, ...(reference ? { reference } : {}) }
    );
    if (written === 0) throw duplicate();

    // Two payments recorded at the same moment could each have fitted alone.
    const after = await balanceOf(party, partyId);
    if (overdraws(kind, after.balance)) {
        await financeRepository.removeByKey(key);
        throw AppError.conflict("The balance changed while this was being recorded - check it and try again", "AMOUNT_EXCEEDS_BALANCE");
    }

    const entry = (await financeRepository.findByKey(key))!;
    await recordAudit(actor, `finance.${party}.${kind}`, "finance", String(entry._id), ["amount", ...(reference ? ["reference"] : []), ...(note ? ["note"] : [])]);
    if (who.notify) {
        await notifyUser(
            who.notify,
            `finance.${kind}`,
            kind === "payout"
                ? financeMessages.payout(amount, settings.currency, party === "restaurant" ? { en: who.name, ar: who.nameAr } : null, reference)
                : financeMessages.collection(amount, settings.currency, reference),
            { entryId: String(entry._id), amount }
        );
    }
    logger.info(`Finance: ${kind} of ${amount} ${settings.currency} recorded for ${party} ${partyId} by ${actor.id}`);
    return {
        message: kind === "payout" ? `Payout of ${amount} recorded` : `Collection of ${amount} recorded`,
        entry: toEntry(entry),
        balance: toBalance(after),
    };
}

/* --------------------------------------------------------------- summary */

/**
 * The platform's side of the orders booked in a window - what customers paid,
 * what the restaurants earned, what the platform kept - and what is
 * outstanding right now, each way.
 */
export async function summary(query: DateRange): Promise<FinanceSummaryResponse> {
    const to = query.to ?? new Date();
    const from = query.from ?? new Date(to.getTime() - 30 * DAY);
    assertRange({ from, to });
    if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * DAY) throw AppError.badRequest(`A summary covers at most ${MAX_RANGE_DAYS} days`, "INVALID_RANGE");

    const [orderIds, restaurants, drivers, settings] = await Promise.all([
        financeRepository.orderIdsBookedBetween(from, to),
        financeRepository.allFor("restaurant"),
        financeRepository.allFor("driver"),
        getPlatformSettings(),
    ]);
    const orders = await orderRepository.findManyByIds([...new Set(orderIds)]);
    return {
        range: { from: from.toISOString(), to: to.toISOString(), currency: settings.currency },
        delivered: summariseSettled(orders.map((o) => ({ ...o, driverPaid: carriedByDriver(o) ? o.driverPay?.amount ?? 0 : 0 }))),
        outstanding: {
            restaurants: outstandingOf(balancesOf(restaurants).values()),
            drivers: outstandingOf(balancesOf(drivers).values()),
        },
    };
}

