import { failure, op } from "./builder";

/** The customer's address book - where checkout delivers to. */

const address = {
    _id: "665f1a119a3e4d0012ab3801",
    label: "home",
    line1: "12 Brazil Street",
    building: "12",
    floor: "4",
    apartment: "8",
    area: "Zamalek",
    city: "Cairo",
    zoneId: "665f1a119a3e4d0012ab3501",
    zone: { _id: "665f1a119a3e4d0012ab3501", name: "Zamalek", city: "Cairo", isActive: true },
    phone: "+20 100 000 0000",
    notes: "Ring twice",
    location: { lat: 30.0626, lng: 31.2197 },
    isDefault: true,
    isDeliverable: true,
    createdAt: "2026-03-01T09:00:00.000Z",
    updatedAt: "2026-03-01T09:00:00.000Z",
};
const { _id: _i, zone: _z, isDeliverable: _dl, createdAt: _c, updatedAt: _u, ...addressBody } = address;

const notFound = failure("ADDRESS_NOT_FOUND - no such address in YOUR address book", "ADDRESS_NOT_FOUND", "Address not found");
const zoneUnavailable = failure(
    "VALIDATION_ERROR / ZONE_NOT_AVAILABLE - a field failed validation, `zoneId` is not an active delivery zone, or no drawn zone covers the pin; " +
        "OUTSIDE_ZONE - the pin is outside the drawn area of the zone named",
    "ZONE_NOT_AVAILABLE",
    "We do not deliver to this area"
);

const rules =
    "Every address is in a delivery zone: send `zoneId` (pick from GET /delivery/zones), or just a `location` pin inside a " +
    "zone drawn on the map and the zone is found for you. A pin must fall inside the drawn area of the zone named; moving " +
    "the pin of a saved address into another drawn zone moves the address there. `isDeliverable` is false when the zone " +
    "has since been deactivated or deleted, or redrawn so the pin is outside - checkout refuses such an address until it is edited. " +
    "The first address becomes the default; there is always exactly one default while the book is non-empty.";

export const addressDocs = {
    "/addresses": {
        get: op({
            tag: "Addresses",
            summary: "My address book",
            description: `Default first, then newest. ${rules}`,
            roles: ["customer"],
            ok: { description: "Every saved address", example: { addresses: [address] } },
        }),
        post: op({
            tag: "Addresses",
            summary: "Save an address",
            description: `\`label\` is home | work | other (default home); \`title\` is an optional name of your own. At most 10 addresses. ${rules}`,
            roles: ["customer"],
            body: { example: addressBody },
            ok: { status: 201, description: "The saved address", example: { message: "Address saved", address } },
            errors: {
                409: failure("ADDRESS_LIMIT_REACHED - the book already holds 10 addresses", "ADDRESS_LIMIT_REACHED", "You can keep up to 10 addresses; delete one first"),
                422: zoneUnavailable,
            },
        }),
    },

    "/addresses/{id}": {
        get: op({
            tag: "Addresses",
            summary: "One of my addresses",
            roles: ["customer"],
            params: [{ name: "id" }],
            ok: { description: "The address", example: { address } },
            errors: { 404: notFound },
        }),
        patch: op({
            tag: "Addresses",
            summary: "Edit an address",
            description:
                "Any field. An empty string removes an optional text field (title, building, floor, apartment, area, " +
                "phone, notes). `isDefault` accepts only `true` - to move the default, choose another address.",
            roles: ["customer"],
            params: [{ name: "id" }],
            body: { example: { notes: "", floor: "5" } },
            ok: { description: "The updated address", example: { message: "Address updated", address } },
            errors: { 404: notFound, 422: zoneUnavailable },
        }),
        delete: op({
            tag: "Addresses",
            summary: "Delete an address",
            description: "Deleting the default promotes the newest remaining address.",
            roles: ["customer"],
            params: [{ name: "id" }],
            ok: { description: "Deleted", example: { message: "Address deleted" } },
            errors: { 404: notFound },
        }),
    },

    "/addresses/{id}/default": {
        put: op({
            tag: "Addresses",
            summary: "Make an address the default",
            roles: ["customer"],
            params: [{ name: "id" }],
            ok: { description: "The new default", example: { message: "Default address updated", address } },
            errors: { 404: notFound },
        }),
    },
};
