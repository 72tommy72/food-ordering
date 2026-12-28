import { pointInPolygon, polygonArea } from "../../common/geo";
import { deliveryRepository } from "./delivery.repository";
import { arabicValue } from "../../common/i18n/arabic";
import { toZoneResponse } from "./delivery.mapper";
import {
    DeliveryQuote,
    ListZonesQuery,
    ManageZonesQuery,
    QuoteQuery,
    ZoneInput,
    ZoneListResponse,
    ZonePageResponse,
    ZoneResponse,
    ZoneUpdateInput,
} from "./delivery.types";
import { ZoneRecord } from "./delivery.repository";
import { restaurantRepository } from "../Restaurant/restaurant.repository";
import { recordAudit } from "../Audit/audit.service";
import { AppError } from "../../common/errors/app-error";
import { Actor } from "../../common/types/actor";

const ZONE_NOT_FOUND = () => AppError.notFound("Delivery zone not found", "ZONE_NOT_FOUND");

/** The `{ city, name }` unique index, reported in words a client can show. */
const zoneExists = (error: unknown): never => {
    if ((error as { code?: number })?.code === 11000) {
        throw AppError.conflict("A delivery zone with this name already exists in this city", "ZONE_EXISTS");
    }
    throw error;
};

export async function listActiveZones(query: ListZonesQuery): Promise<ZoneListResponse> {
    return { zones: (await deliveryRepository.findActive(query.city)).map(toZoneResponse) };
}

export async function listZones(query: ManageZonesQuery): Promise<ZonePageResponse> {
    const page = await deliveryRepository.findPage(query);
    const serving = await deliveryRepository.countBranchesServingMany(page.items.map((z) => String(z._id)));
    return { zones: page.items.map((z) => ({ ...toZoneResponse(z), branchCount: serving.get(String(z._id)) ?? 0 })), pagination: page.meta };
}

export async function createZone(actor: Actor, input: ZoneInput): Promise<{ message: string; zone: ZoneResponse }> {
    const zone = await deliveryRepository.create({ ...input, nameAr: arabicValue(input.nameAr), isActive: input.isActive ?? true }).catch(zoneExists);
    await recordAudit(actor, "zone.create", "zone", String(zone._id), Object.keys(input));
    return { message: "Delivery zone created", zone: toZoneResponse(zone) };
}

export async function updateZone(
    actor: Actor,
    id: string,
    input: ZoneUpdateInput
): Promise<{ message: string; zone: ZoneResponse }> {
    const zone = await deliveryRepository
        .updateById(id, input.nameAr !== undefined ? { ...input, nameAr: arabicValue(input.nameAr) } : input)
        .catch(zoneExists);
    if (!zone) throw ZONE_NOT_FOUND();
    await recordAudit(actor, "zone.update", "zone", id, Object.keys(input));
    return { message: "Delivery zone updated", zone: toZoneResponse(zone) };
}

/**
 * Refused while any branch still delivers into the zone - removing it would
 * silently change which customers those branches can serve. Deactivating the
 * zone is the way to stop taking orders into it.
 */
export async function deleteZone(actor: Actor, id: string): Promise<{ message: string }> {
    const serving = await deliveryRepository.countBranchesServing(id);
    if (serving > 0) {
        throw AppError.conflict(
            `${serving} branch${serving === 1 ? " still serves" : "es still serve"} this zone; remove it from them or deactivate it`,
            "ZONE_IN_USE"
        );
    }
    const deleted = await deliveryRepository.deleteById(id);
    if (!deleted) throw ZONE_NOT_FOUND();
    await recordAudit(actor, "zone.delete", "zone", id);
    return { message: "Delivery zone deleted" };
}

/**
 * The delivery terms from one branch into one zone - the ONE place a delivery
 * fee, minimum and arrival estimate are decided, used by the quote endpoint and
 * by checkout alike.
 *
 * An inactive zone, or one the branch does not serve, is not an error here: the
 * quote says `served: false`, and checkout is what refuses it.
 */
export async function quoteDelivery(branchId: string, zoneId: string): Promise<{ quote: DeliveryQuote; zone: ZoneRecord }> {
    const [zone, branch] = await Promise.all([
        deliveryRepository.findById(zoneId),
        restaurantRepository.findBranchById(branchId),
    ]);
    if (!zone) throw ZONE_NOT_FOUND();
    if (!branch) throw AppError.notFound("Branch not found", "BRANCH_NOT_FOUND");

    const served = zone.isActive && (branch.servesZones ?? []).some((z) => String(z) === String(zone._id));
    return {
        zone,
        quote: {
            served,
            zone: { _id: String(zone._id), name: zone.name, nameAr: zone.nameAr ?? null, city: zone.city },
            fee: zone.fee,
            minimumOrder: zone.minimumOrder,
            etaMinutes: branch.preparationMinutes + zone.etaMinutes,
        },
    };
}

/**
 * The public quote. Only what a customer can see is quoted: a branch of a
 * listed restaurant, into an active zone - anything else answers 404 exactly
 * like an unknown id, so the endpoint reveals nothing the catalogue hides.
 */
export async function getQuote({ branchId, zoneId }: QuoteQuery): Promise<{ quote: DeliveryQuote }> {
    const pair = await restaurantRepository.findBranchWithRestaurant(branchId);
    if (!pair || !pair.restaurant.isActive) throw AppError.notFound("Branch not found", "BRANCH_NOT_FOUND");
    const zone = await deliveryRepository.findById(zoneId);
    if (!zone || !zone.isActive) throw ZONE_NOT_FOUND();
    const { quote } = await quoteDelivery(branchId, zoneId);
    return { quote };
}

/* ------------------------------------------------------------- the map */

/**
 * The active zone a pin falls in, among zones drawn on the map. Where drawn
 * zones overlap, the smallest one wins (a neighbourhood inside a district).
 */
export async function zoneAt(point: { lat: number; lng: number }): Promise<ZoneRecord | null> {
    const containing = (await deliveryRepository.findActiveWithBoundary()).filter((z) => pointInPolygon(point, z.boundary!));
    if (containing.length === 0) return null;
    return containing.sort((a, b) => polygonArea(a.boundary!) - polygonArea(b.boundary!))[0];
}

/** Whether a pin is acceptable for a zone: always for a zone with no area drawn. */
export const pinFitsZone = (zone: Pick<ZoneRecord, "boundary">, point?: { lat: number; lng: number } | null): boolean =>
    !point || !zone.boundary || zone.boundary.length < 3 || pointInPolygon(point, zone.boundary);

/** GET /delivery/zones/locate - which zone a pin is in (null when none delivers there). */
export async function locateZone(point: { lat: number; lng: number }): Promise<{ zone: ZoneResponse | null }> {
    const zone = await zoneAt(point);
    return { zone: zone ? toZoneResponse(zone) : null };
}
