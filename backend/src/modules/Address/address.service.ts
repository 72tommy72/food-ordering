import { Types } from "mongoose";
import { AddressRecord, AddressWriteAttributes, addressRepository } from "./address.repository";
import { toAddressResponse } from "./address.mapper";
import { AddressInput, AddressResponse, AddressUpdateInput, CLEARABLE_FIELDS, MAX_ADDRESSES, ZoneSummary } from "./address.types";
import { deliveryRepository, ZoneRecord } from "../Delivery/delivery.repository";
import { pinFitsZone, zoneAt } from "../Delivery/delivery.service";
import { AppError } from "../../common/errors/app-error";

/**
 * The address book. Rules:
 *
 *  - an address is in exactly one delivery zone, and a NEW zone assignment must
 *    name an active zone (an existing address whose zone is later deactivated
 *    is kept, reported `isDeliverable: false`, and refused by checkout);
 *  - at most MAX_ADDRESSES per account;
 *  - exactly one default whenever the book is non-empty: the first address
 *    becomes the default, choosing a new default clears the old one, and
 *    deleting the default promotes the newest remaining address.
 */

const ADDRESS_NOT_FOUND = () => AppError.notFound("Address not found", "ADDRESS_NOT_FOUND");

const summary = (zone: ZoneRecord): ZoneSummary => ({
    _id: String(zone._id),
    name: zone.name,
    city: zone.city,
    isActive: zone.isActive,
});

async function present(records: AddressRecord[]): Promise<AddressResponse[]> {
    const zones = await deliveryRepository.findManyByIds([...new Set(records.map((r) => String(r.zoneId)))]);
    const byId = new Map(zones.map((z) => [String(z._id), z]));
    const served = await addressRepository.restaurantsPerZone(zones.filter((z) => z.isActive).map((z) => String(z._id)));
    return records.map((r) => {
        const zone = byId.get(String(r.zoneId));
        // Deliverable: the zone is active and (when its area is drawn) the pin is still inside it.
        const deliverable = !!zone?.isActive && pinFitsZone(zone, r.location);
        return { ...toAddressResponse(r, zone ? summary(zone) : null, deliverable), restaurantsServing: deliverable ? served.get(String(r.zoneId)) ?? 0 : 0 };
    });
}

async function presentOne(record: AddressRecord): Promise<AddressResponse> {
    return (await present([record]))[0];
}

async function assertActiveZone(zoneId: string): Promise<ZoneRecord> {
    const zone = await deliveryRepository.findById(zoneId);
    if (!zone || !zone.isActive) {
        throw new AppError("We do not deliver to this area", 422, "ZONE_NOT_AVAILABLE", [
            { field: "zoneId", message: "Unknown or inactive delivery zone" },
        ]);
    }
    return zone;
}

/**
 * The zone an address belongs to: the one named, whose drawn area (if it has
 * one) must contain the pin - or, with no zone named, the zone the pin falls in.
 */
export async function zoneForAddress(zoneId: string | undefined, location: { lat: number; lng: number } | undefined, field = "zoneId"): Promise<ZoneRecord> {
    if (zoneId) {
        const zone = await assertActiveZone(zoneId);
        if (!pinFitsZone(zone, location)) {
            throw new AppError(`This location is outside ${zone.name}`, 422, "OUTSIDE_ZONE", [{ field: "location", message: `Move the pin inside ${zone.name}, or choose the zone it is in` }]);
        }
        return zone;
    }
    const found = location ? await zoneAt(location) : null;
    if (!found) {
        throw new AppError("We do not deliver to this location yet", 422, "ZONE_NOT_AVAILABLE", [{ field, message: "No delivery zone covers this pin - choose a zone" }]);
    }
    return found;
}

export async function listAddresses(userId: string): Promise<{ addresses: AddressResponse[]; limit: number }> {
    return { addresses: await present(await addressRepository.listFor(userId)), limit: MAX_ADDRESSES };
}

export async function getAddress(userId: string, id: string): Promise<{ address: AddressResponse }> {
    const record = await addressRepository.findOwned(userId, id);
    if (!record) throw ADDRESS_NOT_FOUND();
    return { address: await presentOne(record) };
}

export async function createAddress(userId: string, input: AddressInput): Promise<{ message: string; address: AddressResponse }> {
    const count = await addressRepository.countFor(userId);
    if (count >= MAX_ADDRESSES) {
        throw AppError.conflict(`You can keep up to ${MAX_ADDRESSES} addresses; delete one first`, "ADDRESS_LIMIT_REACHED");
    }
    const zone = await zoneForAddress(input.zoneId, input.location);

    const isDefault = count === 0 || input.isDefault === true;
    const { zoneId: _z, isDefault: _d, ...rest } = input;
    const attributes: AddressWriteAttributes = { ...dropEmpty(rest), zoneId: zone._id, isDefault };

    const created = await addressRepository.create(userId, attributes);
    if (isDefault) await addressRepository.clearDefaultExcept(userId, created._id);
    return { message: "Address saved", address: await presentOne(created) };
}

export async function updateAddress(
    userId: string,
    id: string,
    input: AddressUpdateInput
): Promise<{ message: string; address: AddressResponse }> {
    const existing = await addressRepository.findOwned(userId, id);
    if (!existing) throw ADDRESS_NOT_FOUND();

    // A new zone must be active; a new pin must sit inside the address's (new or kept) zone if it is drawn.
    if (input.zoneId !== undefined && input.zoneId !== String(existing.zoneId)) {
        await zoneForAddress(input.zoneId, input.location ?? existing.location);
    } else if (input.location !== undefined) {
        const kept = await deliveryRepository.findById(String(existing.zoneId));
        if (kept && !pinFitsZone(kept, input.location)) {
            // The pin moved out of its zone: follow it into the zone it is now in, if any.
            const moved = await zoneAt(input.location);
            if (!moved) await zoneForAddress(String(existing.zoneId), input.location);
            else input = { ...input, zoneId: String(moved._id) };
        }
    }

    const set: AddressWriteAttributes = {};
    const unset: string[] = [];
    for (const [key, value] of Object.entries(input) as Array<[keyof AddressUpdateInput, unknown]>) {
        if (key === "zoneId") set.zoneId = new Types.ObjectId(String(value));
        else if (key === "isDefault") continue; // handled below
        else if (value === "" && (CLEARABLE_FIELDS as readonly string[]).includes(key)) unset.push(key);
        else (set as Record<string, unknown>)[key] = value;
    }
    // Unsetting the default is not a thing: pick another address as default instead.
    if (input.isDefault === true) set.isDefault = true;

    const updated = await addressRepository.updateOwned(userId, id, set, unset);
    if (!updated) throw ADDRESS_NOT_FOUND();
    if (input.isDefault === true) await addressRepository.clearDefaultExcept(userId, updated._id);
    return { message: "Address updated", address: await presentOne(updated) };
}

export async function setDefaultAddress(userId: string, id: string): Promise<{ message: string; address: AddressResponse }> {
    const updated = await addressRepository.updateOwned(userId, id, { isDefault: true });
    if (!updated) throw ADDRESS_NOT_FOUND();
    await addressRepository.clearDefaultExcept(userId, updated._id);
    return { message: "Default address updated", address: await presentOne(updated) };
}

export async function deleteAddress(userId: string, id: string): Promise<{ message: string }> {
    const deleted = await addressRepository.deleteOwned(userId, id);
    if (!deleted) throw ADDRESS_NOT_FOUND();
    if (deleted.isDefault) await addressRepository.promoteNewest(userId);
    return { message: "Address deleted" };
}

/**
 * The address checkout delivers to: the customer's own, in a zone that exists
 * and is active. The only way Order reads an address book.
 */
export async function resolveDeliveryAddress(
    userId: string,
    addressId: string
): Promise<{ address: AddressRecord; zone: ZoneRecord }> {
    const address = await addressRepository.findOwned(userId, addressId);
    if (!address) throw ADDRESS_NOT_FOUND();
    const zone = await deliveryRepository.findById(String(address.zoneId));
    if (!zone || !zone.isActive) {
        throw AppError.conflict("We no longer deliver to this address's area. Edit the address or choose another.", "ZONE_NOT_AVAILABLE");
    }
    // The zone's area may have been redrawn since the address was saved.
    if (!pinFitsZone(zone, address.location)) {
        throw AppError.conflict(`This address is no longer inside ${zone.name}. Edit the address or choose another.`, "OUTSIDE_ZONE");
    }
    return { address, zone };
}

/** `""` on create means "not given". */
function dropEmpty<T extends Record<string, unknown>>(input: T): Partial<T> {
    return Object.fromEntries(Object.entries(input).filter(([, v]) => v !== "" && v !== undefined)) as Partial<T>;
}
