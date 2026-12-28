import type { PaginationMeta, PaginationParams } from "../../common/http/pagination";

export interface ZoneInput {
    name: string;
    /** "" or null clears it. */
    nameAr?: string | null;
    city: string;
    /** Arabic display name, when the stored city name is not Arabic (seeded content). */
    cityAr?: string;
    fee: number;
    minimumOrder: number;
    etaMinutes: number;
    isActive?: boolean;
    /** The area on the map; null removes it. */
    boundary?: Array<{ lat: number; lng: number }> | null;
}

export type ZoneUpdateInput = Partial<ZoneInput>;

export interface LocateZoneQuery {
    lat: number;
    lng: number;
}

export interface ListZonesQuery {
    city?: string;
}

export interface ManageZonesQuery extends PaginationParams {
    city?: string;
    isActive?: boolean;
}

export interface QuoteQuery {
    branchId: string;
    zoneId: string;
}

export interface ZoneResponse {
    _id: string;
    name: string;
    nameAr: string | null;
    city: string;
    fee: number;
    minimumOrder: number;
    etaMinutes: number;
    isActive: boolean;
    /** The area drawn on the map, or null when the zone is matched by name only. */
    boundary: Array<{ lat: number; lng: number }> | null;
    /** Administrators' list only: how many branches deliver into it. */
    branchCount?: number;
    createdAt: string;
    updatedAt: string;
}

/** What a customer is told before checkout about delivering from one branch to one zone. */
export interface DeliveryQuote {
    served: boolean;
    zone: { _id: string; name: string; nameAr: string | null; city: string };
    fee: number;
    minimumOrder: number;
    /** Branch preparation time + zone travel time. */
    etaMinutes: number;
}

export interface ZoneListResponse {
    zones: ZoneResponse[];
}

export interface ZonePageResponse {
    zones: ZoneResponse[];
    pagination: PaginationMeta;
}
