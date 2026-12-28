/**
 * A customer's saved delivery addresses. Every address names the delivery
 * ZONE it is in - that is what checkout prices the delivery from and what a
 * branch's `servesZones` is matched against, so an address without a zone
 * could never be delivered to.
 */

export const ADDRESS_LABELS = ["home", "work", "other"] as const;
export type AddressLabel = (typeof ADDRESS_LABELS)[number];

/** How many addresses one account may keep. */
export const MAX_ADDRESSES = 10;

export interface GeoPoint {
    lat: number;
    lng: number;
}

export interface AddressInput {
    label: AddressLabel;
    /** A name of the customer's own ("Mum's"), shown instead of the label. */
    title?: string;
    line1: string;
    building?: string;
    floor?: string;
    apartment?: string;
    area?: string;
    city: string;
    /** Optional when `location` is given and falls in a zone drawn on the map. */
    zoneId?: string;
    phone?: string;
    notes?: string;
    location?: GeoPoint;
    isDefault?: boolean;
}

export type AddressUpdateInput = Partial<AddressInput>;

/** Clearable optional fields: `""` in an update removes them. */
export const CLEARABLE_FIELDS = ["title", "building", "floor", "apartment", "area", "phone", "notes"] as const;

export interface ZoneSummary {
    _id: string;
    name: string;
    city: string;
    isActive: boolean;
}

export interface AddressResponse {
    _id: string;
    label: AddressLabel;
    title?: string;
    line1: string;
    building?: string;
    floor?: string;
    apartment?: string;
    area?: string;
    areaAr?: string;
    city: string;
    cityAr?: string;
    zoneId: string;
    /** `null` when the zone has since been deleted - the address must be edited before use. */
    zone: ZoneSummary | null;
    phone?: string;
    notes?: string;
    location?: GeoPoint;
    isDefault: boolean;
    /** False when the zone is gone or inactive: checkout will refuse it. */
    isDeliverable: boolean;
    /** Active restaurants with a branch delivering to this address's zone (0 when not deliverable). */
    restaurantsServing?: number;
    createdAt: string;
    updatedAt: string;
}
