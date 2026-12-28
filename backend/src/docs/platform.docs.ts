import { failure, op, pagingQuery, paginationExample } from "./builder";

/**
 * Platform settings and delivery zones: the two things every order reads
 * before it is priced - which currency, whether ordering is open at all, and
 * what it costs to deliver from a branch into an area.
 */

const settings = {
    currency: "EGP",
    isAcceptingOrders: true,
    timezone: "Africa/Cairo",
    loyalty: { enabled: true, pointsPerUnit: 0.1, pointValue: 0.1, minRedeem: 100 },
    referral: { enabled: true, referrerReward: 30, refereeReward: 30 },
    requireVerifiedPhoneForCash: false,
    updatedAt: "2026-03-01T09:00:00.000Z",
};

/** Every operating rule, with its default. */
const rules = {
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
    smsOrderEvents: ["out_for_delivery", "cancelled"],
};
const managedSettings = { currency: "EGP", isAcceptingOrders: true, timezone: "Africa/Cairo", ...rules, updatedAt: "2026-03-01T09:00:00.000Z" };

const rulesNote =
    "The operating rules: `commissionRate` (0-0.5, for restaurants without their own; applies to orders placed from now on); " +
    "`acceptanceTimeoutMinutes` (0-120; an order a restaurant has not accepted by then is cancelled by the platform, 0 = never); " +
    "`autoDispatch` with `maxDeliveriesPerDriver` (1-5) and `dispatchRadiusKm` (1-50) - put the nearest free driver on a " +
    "delivery once the restaurant accepts it; `driverPayPerDelivery` + `driverPayPerKm` - what a driver earns per delivery " +
    "carried; `loyaltyEnabled`, `loyaltyPointsPerUnit` (points per 1 of item sales), `loyaltyPointValue` (worth of a point), " +
    "`loyaltyMinRedeem`; `referralEnabled`, `referrerReward`, `refereeReward` (wallet credit when the invited person's first " +
    "order is delivered); `requireVerifiedPhoneForCash` (cash orders need an SMS-verified phone); `smsOrderEvents` (any of " +
    "`processing`, `ready`, `out_for_delivery`, `delivered`, `cancelled` - texted to the customer's verified phone as well, " +
    "unless the customer switched SMS off; empty = no SMS).";

const zone = {
    _id: "665f1a119a3e4d0012ab3501",
    name: "Zamalek",
    nameAr: "الزمالك",
    city: "Cairo",
    fee: 25,
    minimumOrder: 100,
    etaMinutes: 25,
    isActive: true,
    boundary: [
        { lat: 30.0702, lng: 31.2161 },
        { lat: 30.0705, lng: 31.2262 },
        { lat: 30.0521, lng: 31.2268 },
        { lat: 30.0518, lng: 31.2159 },
    ],
    createdAt: "2026-02-01T10:00:00.000Z",
    updatedAt: "2026-02-01T10:00:00.000Z",
};
const boundaryNote =
    "`boundary` (optional) is the zone drawn on the map: 3-200 `{ lat, lng }` corners. With it, an address pin must fall " +
    "inside the zone, and a pin alone finds the zone (GET /delivery/zones/locate); `null` in an update removes it. A zone " +
    "without one is matched by name only.";

const zoneNotFound = failure("ZONE_NOT_FOUND - no delivery zone has this id", "ZONE_NOT_FOUND", "Delivery zone not found");
const duplicateZone = failure(
    "ZONE_EXISTS - a zone with this name already exists in this city",
    "ZONE_EXISTS",
    "A delivery zone with this name already exists in this city"
);

export const settingsDocs = {
    "/settings": {
        get: op({
            tag: "Settings",
            summary: "Platform settings",
            description:
                "The currency every price is in, whether the platform is taking orders at all, the IANA time zone opening " +
                "hours are read in, and what the customer app shows about loyalty points, invitations and phone verification. " +
                "Clients read this once at start-up.",
            ok: { description: "The current settings", example: { settings } },
        }),
        patch: op({
            tag: "Settings",
            summary: "Change platform settings",
            description:
                "Any of `currency` (EGP | USD | EUR | GBP | SAR | AED), `isAcceptingOrders` (the platform-wide " +
                "brake: browsing continues, checkout and cash orders answer 409 ORDERING_PAUSED), `timezone` " +
                "(an IANA zone such as `Africa/Cairo`), and any operating rule. " +
                rulesNote +
                " Recorded in the audit log as field names only.",
            roles: ["admin"],
            body: { example: { isAcceptingOrders: false, acceptanceTimeoutMinutes: 8 } },
            ok: { description: "Every setting after the change", example: { message: "Settings updated", settings: { ...managedSettings, isAcceptingOrders: false, acceptanceTimeoutMinutes: 8 } } },
            errors: {
                409: failure(
                    "CURRENCY_LOCKED - the finance ledger already holds amounts in the current currency, so it can no longer change",
                    "CURRENCY_LOCKED",
                    "The finance ledger already holds amounts in another currency - the platform currency can no longer change"
                ),
            },
        }),
    },

    "/settings/manage": {
        get: op({
            tag: "Settings",
            summary: "Platform settings, for administrators",
            description: `The currency, the brake, the time zone and every operating rule. ${rulesNote}`,
            roles: ["admin"],
            ok: { description: "Every setting", example: { settings: managedSettings } },
        }),
    },
};

export const deliveryDocs = {
    "/delivery/zones": {
        get: op({
            tag: "Delivery",
            summary: "Active delivery zones",
            description: "Every zone the platform delivers into, by city then name. For the address and checkout area pickers.",
            query: [{ name: "city", schema: { type: "string" }, description: "Case-insensitive, matched literally" }],
            ok: { description: "The active zones", example: { zones: [zone] } },
        }),
        post: op({
            tag: "Delivery",
            summary: "Create a delivery zone",
            description: `\`fee\` and \`minimumOrder\` are in the platform currency; \`etaMinutes\` is travel time only (the branch adds its preparation time). ${boundaryNote}`,
            roles: ["admin"],
            body: { example: { name: "Zamalek", nameAr: "الزمالك", city: "Cairo", fee: 25, minimumOrder: 100, etaMinutes: 25, boundary: zone.boundary } },
            ok: { status: 201, description: "The new zone", example: { message: "Delivery zone created", zone } },
            errors: { 409: duplicateZone },
        }),
    },

    "/delivery/zones/locate": {
        get: op({
            tag: "Delivery",
            summary: "Which zone a map pin is in",
            description: "Among active zones drawn on the map, the one containing the pin (the smallest, where drawn zones overlap). `zone` is null when no drawn zone covers it - the app then asks the customer to pick a zone.",
            query: [
                { name: "lat", schema: { type: "number", minimum: -90, maximum: 90 }, required: true },
                { name: "lng", schema: { type: "number", minimum: -180, maximum: 180 }, required: true },
            ],
            ok: { description: "The zone, or null", example: { zone } },
        }),
    },

    "/delivery/zones/manage": {
        get: op({
            tag: "Delivery",
            summary: "All delivery zones (paged)",
            description: "Active and inactive zones, for the administration screen.",
            roles: ["admin"],
            query: [
                ...pagingQuery(),
                { name: "city", schema: { type: "string" } },
                { name: "isActive", schema: { type: "boolean" } },
            ],
            ok: { description: "One page of zones, each with `branchCount` (branches delivering into it)", example: { zones: [{ ...zone, branchCount: 3 }], pagination: paginationExample } },
        }),
    },

    "/delivery/zones/{id}": {
        patch: op({
            tag: "Delivery",
            summary: "Edit a delivery zone",
            description: `Any field of the zone. Deactivating a zone stops checkout into it without touching the branches that serve it. ${boundaryNote} Redrawing it makes saved addresses whose pin is now outside undeliverable until edited.`,
            roles: ["admin"],
            params: [{ name: "id" }],
            body: { example: { fee: 30, isActive: true } },
            ok: { description: "The updated zone", example: { message: "Delivery zone updated", zone: { ...zone, fee: 30 } } },
            errors: { 404: zoneNotFound, 409: duplicateZone },
        }),
        delete: op({
            tag: "Delivery",
            summary: "Delete a delivery zone",
            description: "Refused while any branch still serves the zone - remove it from those branches, or deactivate it instead.",
            roles: ["admin"],
            params: [{ name: "id" }],
            ok: { description: "Deleted", example: { message: "Delivery zone deleted" } },
            errors: {
                404: zoneNotFound,
                409: failure("ZONE_IN_USE - one or more branches still serve this zone", "ZONE_IN_USE", "2 branches still serve this zone; remove it from them or deactivate it"),
            },
        }),
    },

    "/delivery/quote": {
        get: op({
            tag: "Delivery",
            summary: "Delivery terms from a branch into a zone",
            description:
                "The same calculation checkout uses. `served` is false when the zone is inactive or the branch does " +
                "not deliver there - that is an answer, not an error; checkout is what refuses it. `etaMinutes` is " +
                "the branch's preparation time plus the zone's travel time.",
            query: [
                { name: "branchId", schema: { type: "string" }, required: true },
                { name: "zoneId", schema: { type: "string" }, required: true },
            ],
            ok: {
                description: "The quote",
                example: {
                    quote: {
                        served: true,
                        zone: { _id: zone._id, name: zone.name, city: zone.city },
                        fee: 25,
                        minimumOrder: 100,
                        etaMinutes: 45,
                    },
                },
            },
            errors: {
                404: failure("ZONE_NOT_FOUND / BRANCH_NOT_FOUND - either id is unknown", "ZONE_NOT_FOUND", "Delivery zone not found"),
            },
        }),
    },
};
