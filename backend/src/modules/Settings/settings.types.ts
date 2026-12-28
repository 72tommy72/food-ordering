import type { Currency } from "./settings.model";

export type { Currency };

/**
 * The platform's operating rules an administrator tunes without a release.
 * Every one has a default, so a settings document written before a rule
 * existed reads as if the rule had always been at its default.
 */
export interface OperationalSettings {
    /** The platform's share of each order's items, 0-0.5; a restaurant may have its own. */
    commissionRate: number;
    /** A restaurant that has not accepted an order within this many minutes loses it (0 = never). */
    acceptanceTimeoutMinutes: number;
    /** Put the nearest free driver on a delivery as soon as the restaurant accepts it. */
    autoDispatch: boolean;
    /** Most deliveries one driver carries at once, for automatic dispatch. */
    maxDeliveriesPerDriver: number;
    /** How far from the branch automatic dispatch looks for a driver. */
    dispatchRadiusKm: number;
    /** What a driver earns for each delivery they carry: a base amount ... */
    driverPayPerDelivery: number;
    /** ... plus this much per kilometre from the branch to the customer, when both are on the map. */
    driverPayPerKm: number;
    /** Loyalty points: earned on delivered orders, redeemed into wallet credit. */
    loyaltyEnabled: boolean;
    /** Points earned per 1 unit of currency of item sales (0.1 = one point per 10). */
    loyaltyPointsPerUnit: number;
    /** What one point is worth when redeemed. */
    loyaltyPointValue: number;
    /** The fewest points that can be redeemed at once. */
    loyaltyMinRedeem: number;
    /** Referrals: both people are credited when the invited person's first order is delivered. */
    referralEnabled: boolean;
    referrerReward: number;
    refereeReward: number;
    /** Cash orders need a phone number verified by SMS code (a brake on fake cash orders). */
    requireVerifiedPhoneForCash: boolean;
    /** Order events texted to the customer's verified phone, besides the in-app and push notification (empty = no SMS). */
    smsOrderEvents: OrderSmsEvent[];
}

/** The order moments a customer can be texted about. */
export const ORDER_SMS_EVENTS = ["processing", "ready", "out_for_delivery", "delivered", "cancelled"] as const;
export type OrderSmsEvent = (typeof ORDER_SMS_EVENTS)[number];

export const OPERATIONAL_DEFAULTS: OperationalSettings = {
    commissionRate: 0.15,
    acceptanceTimeoutMinutes: 10,
    autoDispatch: false,
    maxDeliveriesPerDriver: 2,
    dispatchRadiusKm: 10,
    driverPayPerDelivery: 0,
    driverPayPerKm: 0,
    loyaltyEnabled: false,
    loyaltyPointsPerUnit: 0.1,
    loyaltyPointValue: 0.1,
    loyaltyMinRedeem: 100,
    referralEnabled: false,
    referrerReward: 0,
    refereeReward: 0,
    requireVerifiedPhoneForCash: false,
    smsOrderEvents: [],
};

export interface SettingsRecord extends Partial<OperationalSettings> {
    currency: Currency;
    isAcceptingOrders: boolean;
    timezone: string;
    updatedAt: Date;
}

/** What every module reads: the stored settings with every default filled in. */
export type PlatformSettingsView = SettingsRecord & OperationalSettings;

export interface UpdateSettingsInput extends Partial<OperationalSettings> {
    currency?: Currency;
    isAcceptingOrders?: boolean;
    timezone?: string;
}

export interface SettingsResponse {
    currency: Currency;
    isAcceptingOrders: boolean;
    timezone: string;
    /** What the customer app shows about points and invitations. */
    loyalty: { enabled: boolean; pointsPerUnit: number; pointValue: number; minRedeem: number };
    referral: { enabled: boolean; referrerReward: number; refereeReward: number };
    requireVerifiedPhoneForCash: boolean;
    updatedAt: string;
}

/** Administrators see every operating rule. */
export type ManagedSettingsResponse = Omit<SettingsResponse, "loyalty" | "referral" | "requireVerifiedPhoneForCash"> & OperationalSettings;
