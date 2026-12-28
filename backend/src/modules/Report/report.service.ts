import { orderRepository } from "../Order/order.repository";
import { OWNER_ONLY, branchScope } from "../Restaurant/restaurant.service";
import { restaurantRepository } from "../Restaurant/restaurant.repository";
import { authRepository } from "../Auth/auth.repository";
import { driverRepository } from "../Driver/driver.repository";
import { getPlatformSettings } from "../Settings/settings.service";
import { AppError } from "../../common/errors/app-error";
import { Actor } from "../../common/types/actor";
import { byPlace, Granularity, PlaceFigure, ProductFigure, ReportOrder, series, SeriesPoint, summarise, Summary, topProducts } from "./report.fold";

/**
 * Figures for dashboards. Every read is scoped the way order lists are: an
 * administrator sees the platform, a vendor sees the branches they own (and a
 * `branchId` outside them yields nothing). The arithmetic is in report.fold.ts.
 */

export interface ReportQuery {
    from?: Date;
    to?: Date;
    branchId?: string;
}

const DAY = 86_400_000;
const MAX_RANGE_DAYS = 366;

interface Window {
    from: Date;
    to: Date;
    currency: string;
    timezone: string;
    orders: ReportOrder[];
}

async function window(actor: Actor, query: ReportQuery): Promise<Window> {
    const to = query.to ?? new Date();
    const from = query.from ?? new Date(to.getTime() - 30 * DAY);
    if (from > to) throw AppError.badRequest("`from` must be before `to`", "INVALID_RANGE");
    if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * DAY) throw AppError.badRequest(`A report covers at most ${MAX_RANGE_DAYS} days`, "INVALID_RANGE");

    const scope = await branchScope(actor, "own");
    // Figures are money: a restaurant's staff are told so instead of being shown an empty report.
    if (scope && actor.role === "vendor") {
        const operated = (await branchScope(actor, "operate")) ?? [];
        if (query.branchId ? !scope.includes(query.branchId) && operated.includes(query.branchId) : scope.length === 0 && operated.length > 0) throw OWNER_ONLY();
    }
    const branchIds = query.branchId ? (scope ? scope.filter((id) => id === query.branchId) : [query.branchId]) : scope;
    const [orders, settings] = await Promise.all([orderRepository.findForReport(branchIds, from, to), getPlatformSettings()]);
    return { from, to, currency: settings.currency, timezone: settings.timezone, orders: orders as unknown as ReportOrder[] };
}

const range = (w: Window) => ({ from: w.from.toISOString(), to: w.to.toISOString(), currency: w.currency, timezone: w.timezone });

export async function dashboard(actor: Actor, query: ReportQuery): Promise<{
    range: ReturnType<typeof range>;
    summary: Summary;
    series: SeriesPoint[];
    topProducts: ProductFigure[];
    branches: PlaceFigure[];
    platform?: { customers: number; vendors: number; drivers: number; driversOnShift: number; restaurants: number; listedRestaurants: number };
}> {
    const w = await window(actor, query);
    const platform =
        actor.role === "admin"
            ? await Promise.all([
                  authRepository.countByRole("customer"),
                  authRepository.countByRole("vendor"),
                  authRepository.countByRole("driver"),
                  driverRepository.countOnShift(),
                  restaurantRepository.countRestaurants(),
                  restaurantRepository.countRestaurants(true),
              ]).then(([customers, vendors, drivers, driversOnShift, restaurants, listedRestaurants]) => ({
                  customers,
                  vendors,
                  drivers,
                  driversOnShift,
                  restaurants,
                  listedRestaurants,
              }))
            : undefined;

    return {
        range: range(w),
        summary: summarise(w.orders),
        series: series(w.orders, w.from, w.to, w.timezone, "day"),
        topProducts: topProducts(w.orders, 5),
        branches: byPlace(w.orders, "branch"),
        ...(platform ? { platform } : {}),
    };
}

export async function sales(actor: Actor, query: ReportQuery & { groupBy?: Granularity }): Promise<{ range: ReturnType<typeof range>; groupBy: Granularity; series: SeriesPoint[]; summary: Summary }> {
    const w = await window(actor, query);
    const groupBy = query.groupBy ?? "day";
    return { range: range(w), groupBy, series: series(w.orders, w.from, w.to, w.timezone, groupBy), summary: summarise(w.orders) };
}

export async function bestSellers(actor: Actor, query: ReportQuery & { limit?: number }): Promise<{ range: ReturnType<typeof range>; products: ProductFigure[] }> {
    const w = await window(actor, query);
    return { range: range(w), products: topProducts(w.orders, query.limit ?? 10) };
}

/** Administrators: every restaurant side by side. */
export async function restaurantLeaderboard(actor: Actor, query: ReportQuery): Promise<{ range: ReturnType<typeof range>; restaurants: PlaceFigure[] }> {
    const w = await window(actor, query);
    return { range: range(w), restaurants: byPlace(w.orders, "restaurant") };
}
