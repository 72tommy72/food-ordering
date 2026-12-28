import { settingsRepository } from "./settings.repository";
import {
    ManagedSettingsResponse,
    OPERATIONAL_DEFAULTS,
    OperationalSettings,
    PlatformSettingsView,
    SettingsRecord,
    SettingsResponse,
    UpdateSettingsInput,
} from "./settings.types";
import { AppError } from "../../common/errors/app-error";
import { Actor } from "../../common/types/actor";
import { recordAudit } from "../Audit/audit.service";
import { walletRepository } from "../Wallet/wallet.repository";
import { financeRepository } from "../Finance/finance.repository";
import { Order } from "../Order/order.model";
import { Restaurant } from "../Restaurant/restaurant.model";

/** The default commission when a settings document predates the field. */
export const DEFAULT_COMMISSION_RATE = OPERATIONAL_DEFAULTS.commissionRate;

/** The stored settings with every operating rule filled in from its default. */
export function withDefaults(record: SettingsRecord): PlatformSettingsView {
    const view = { ...record } as PlatformSettingsView;
    for (const key of Object.keys(OPERATIONAL_DEFAULTS) as Array<keyof OperationalSettings>) {
        if (view[key] === undefined || view[key] === null) (view as unknown as Record<string, unknown>)[key] = OPERATIONAL_DEFAULTS[key];
    }
    return view;
}

export const toSettingsResponse = (record: SettingsRecord): SettingsResponse => {
    const s = withDefaults(record);
    return {
        currency: s.currency,
        isAcceptingOrders: s.isAcceptingOrders,
        timezone: s.timezone,
        loyalty: { enabled: s.loyaltyEnabled, pointsPerUnit: s.loyaltyPointsPerUnit, pointValue: s.loyaltyPointValue, minRedeem: s.loyaltyMinRedeem },
        referral: { enabled: s.referralEnabled, referrerReward: s.referrerReward, refereeReward: s.refereeReward },
        requireVerifiedPhoneForCash: s.requireVerifiedPhoneForCash,
        updatedAt: s.updatedAt.toISOString(),
    };
};

export const toManagedSettingsResponse = (record: SettingsRecord): ManagedSettingsResponse => {
    const s = withDefaults(record);
    const rules = Object.fromEntries((Object.keys(OPERATIONAL_DEFAULTS) as Array<keyof OperationalSettings>).map((k) => [k, s[k]])) as unknown as OperationalSettings;
    return { currency: s.currency, isAcceptingOrders: s.isAcceptingOrders, timezone: s.timezone, ...rules, updatedAt: s.updatedAt.toISOString() };
};

export async function getManagedSettings(): Promise<{ settings: ManagedSettingsResponse }> {
    return { settings: toManagedSettingsResponse(await settingsRepository.get()) };
}

/** The settings every other module reads - currency, the brake, the clock, the operating rules. */
export async function getPlatformSettings(): Promise<PlatformSettingsView> {
    return withDefaults(await settingsRepository.get());
}

export async function getSettings(): Promise<{ settings: SettingsResponse }> {
    return { settings: toSettingsResponse(await settingsRepository.get()) };
}

/**
 * The platform-wide brake, asked by checkout and by cash orders before anything
 * is written. Browsing is unaffected: a paused platform still shows its menus.
 */
export async function assertPlatformAcceptingOrders(): Promise<PlatformSettingsView> {
    const settings = await getPlatformSettings();
    if (!settings.isAcceptingOrders) {
        throw AppError.conflict("Ordering is paused right now. Please try again later.", "ORDERING_PAUSED");
    }
    return settings;
}

const isValidTimeZone = (zone: string): boolean => {
    try {
        new Intl.DateTimeFormat("en-GB", { timeZone: zone });
        return true;
    } catch {
        return false;
    }
};

export async function updateSettings(
    actor: Actor,
    input: UpdateSettingsInput
): Promise<{ message: string; settings: ManagedSettingsResponse }> {
    if (input.timezone !== undefined && !isValidTimeZone(input.timezone)) {
        throw new AppError("Validation failed", 422, "VALIDATION_ERROR", [
            { field: "timezone", message: `"${input.timezone}" is not an IANA time zone` },
        ]);
    }
    // Balances add up ledger amounts: once money is booked in one currency, the platform's currency stays.
    // Wallet entries carry no currency of their own - any money in a wallet locks it too.
    if (input.currency !== undefined) {
        const current = (await getPlatformSettings()).currency;
        if ((await financeRepository.hasEntriesOutside(input.currency)) || (input.currency !== current && (await walletRepository.holdsMoney()))) {
            throw AppError.conflict("Money is already booked in another currency - the platform currency can no longer change", "CURRENCY_LOCKED");
        }
    }
    const attributes: UpdateSettingsInput = {};
    if (input.currency !== undefined) attributes.currency = input.currency;
    if (input.isAcceptingOrders !== undefined) attributes.isAcceptingOrders = input.isAcceptingOrders;
    if (input.timezone !== undefined) attributes.timezone = input.timezone;
    for (const key of Object.keys(OPERATIONAL_DEFAULTS) as Array<keyof OperationalSettings>) {
        if (input[key] !== undefined) (attributes as Record<string, unknown>)[key] = input[key];
    }

    const updated = await settingsRepository.update(attributes);
    await recordAudit(actor, "settings.update", "settings", "platform", Object.keys(attributes));
    return { message: "Settings updated", settings: toManagedSettingsResponse(updated) };
}


/**
 * A few real numbers for the sign-in / sign-up side panel, public and cheap:
 * how many kitchens are listed, how long a courier run takes (pick-up to
 * hand-over, last 90 days) and how diners rate their orders. A figure with no
 * data behind it is null rather than invented.
 */
export async function getPublicStats(): Promise<{ kitchens: number; avgCourierMinutes: number | null; dinerRating: number | null; ratedOrders: number }> {
    const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const [kitchens, runs, ratings] = await Promise.all([
        Restaurant.countDocuments({ isActive: true }),
        Order.aggregate([
            { $match: { orderStatus: "delivered", "delivery.pickedUpAt": { $gte: since }, "delivery.deliveredAt": { $exists: true } } },
            { $group: { _id: null, minutes: { $avg: { $divide: [{ $subtract: ["$delivery.deliveredAt", "$delivery.pickedUpAt"] }, 60000] } } } },
        ]),
        Order.aggregate([{ $match: { "rating.restaurant": { $exists: true } } }, { $group: { _id: null, average: { $avg: "$rating.restaurant" }, count: { $sum: 1 } } }]),
    ]);
    const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;
    return {
        kitchens,
        avgCourierMinutes: runs[0]?.minutes ? Math.max(1, Math.round(runs[0].minutes)) : null,
        dinerRating: ratings[0]?.average ? round(ratings[0].average, 2) : null,
        ratedOrders: ratings[0]?.count ?? 0,
    };
}
