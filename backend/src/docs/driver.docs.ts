import { failure, op, pagingQuery, paginationExample } from "./builder";

const driver = {
    userId: "665f1a119a3e4d0012ab3401",
    userName: "rider1",
    email: "rider1@example.com",
    phone: "+20 100 000 0001",
    isActive: true,
    onShift: true,
    vehicle: "motorcycle",
    shiftChangedAt: "2026-03-01T09:00:00.000Z",
    lastLocation: { lat: 30.0626, lng: 31.2197, heading: 90, speed: 8.3, accuracy: 12, at: "2026-03-01T12:14:05.000Z", stale: false },
    activeDeliveries: 1,
    rating: { average: 4.8, count: 214, stars: [1, 2, 6, 30, 175] },
    createdAt: "2026-02-01T10:00:00.000Z",
    updatedAt: "2026-03-01T09:00:00.000Z",
};

const driverNotFound = failure("DRIVER_NOT_FOUND - no such user, or the user does not hold the driver role", "DRIVER_NOT_FOUND", "Driver not found");

export const driverDocs = {
    "/driver/me": {
        get: op({
            tag: "Driver",
            summary: "My driver profile and shift",
            description:
                "Created on first request, OFF shift. `activeDeliveries` counts assigned orders that are " +
                "processing or out for delivery.",
            roles: ["driver"],
            ok: { description: "The driver's profile", example: { driver } },
        }),
        patch: op({
            tag: "Driver",
            summary: "Go on / off shift, set vehicle",
            description:
                "`onShift` and/or `vehicle` (bicycle | motorcycle | car | on_foot). A driver deactivated by an " +
                "administrator cannot go on shift. Going off shift forgets the driver's location.",
            roles: ["driver"],
            body: { example: { onShift: true, vehicle: "motorcycle" } },
            ok: { description: "The updated profile", example: { driver } },
            errors: {
                409: failure("DRIVER_INACTIVE - an administrator has deactivated this driver", "DRIVER_INACTIVE", "This driver account has been deactivated"),
            },
        }),
    },

    "/driver/me/location": {
        put: op({
            tag: "Driver",
            summary: "Report my position",
            description:
                "Sent by the driver's app every 5-10 seconds while on shift (or emit `driver:location` with the same body over " +
                "the realtime socket, at most once a second). Only the latest position is kept. It is passed live as " +
                "`driver.location` to the owners of the restaurants whose orders the driver carries, to a customer only once their " +
                "order is out for delivery, and to administrators. `sharedWithOrders` is how many orders it was shared for. " +
                "`speed` is in m/s, `accuracy` in metres, `heading` in degrees from north.",
            roles: ["driver"],
            body: { example: { lat: 30.0626, lng: 31.2197, heading: 90, speed: 8.3, accuracy: 12 } },
            ok: {
                description: "Stored",
                example: { location: { lat: 30.0626, lng: 31.2197, heading: 90, speed: 8.3, accuracy: 12, at: "2026-03-01T12:14:05.000Z", stale: false }, sharedWithOrders: 1 },
            },
            errors: {
                409: failure(
                    "DRIVER_OFF_SHIFT - go on shift first; DRIVER_INACTIVE - an administrator has deactivated this driver",
                    "DRIVER_OFF_SHIFT",
                    "Go on shift to share your location"
                ),
            },
        }),
    },

    "/driver": {
        get: op({
            tag: "Driver",
            summary: "The rota",
            description:
                "Every driver profile, on-shift first, with each driver's current load. Administrators also get `lastLocation` " +
                "(on-shift drivers only; `stale` when older than two minutes) to pick the nearest driver; vendors see active drivers " +
                "only, with `lastLocation: null` - a restaurant follows a driver on its own orders' tracking view.",
            roles: ["admin", "vendor"],
            query: [
                ...pagingQuery(),
                { name: "onShift", schema: { type: "boolean" } },
                { name: "isActive", schema: { type: "boolean" } },
            ],
            ok: { description: "One page of drivers", example: { drivers: [driver], pagination: paginationExample } },
        }),
    },

    "/driver/{id}/active": {
        patch: op({
            tag: "Driver",
            summary: "Activate or deactivate a driver",
            description:
                "The administrator's switch. Deactivating also takes the driver off shift. Recorded in the audit log.",
            roles: ["admin"],
            params: [{ name: "id", description: "The driver's USER id" }],
            body: { example: { isActive: false } },
            ok: { description: "The updated profile", example: { driver: { ...driver, isActive: false, onShift: false } } },
            errors: { 404: driverNotFound },
        }),
    },
};

export default driverDocs;
