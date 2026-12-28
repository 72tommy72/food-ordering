import type { Vehicle } from "./driver.model";
import type { PaginationMeta, PaginationParams } from "../../common/http/pagination";

export type { Vehicle };

/** `PATCH /driver/me` - what a driver may change about themselves. */
export interface UpdateMyProfileInput {
    onShift?: boolean;
    vehicle?: Vehicle;
}

/** What the repository writes on a profile update: only what changed. */
export interface ProfileUpdateAttributes {
    onShift?: boolean;
    vehicle?: Vehicle;
    shiftChangedAt?: Date;
}

/** `GET /driver` - the rota. */
export interface ListDriversQuery extends PaginationParams {
    onShift?: boolean;
    isActive?: boolean;
}

export interface SetDriverActiveInput {
    id: string;
    isActive: boolean;
}

/**
 * A driver as operators and the driver themselves see them. Keyed by the USER
 * id - the id an operator names when assigning, and the id every order stores.
 */
export interface DriverResponse {
    userId: string;
    userName: string | null;
    email: string | null;
    phone?: string;
    isActive: boolean;
    onShift: boolean;
    vehicle?: Vehicle;
    shiftChangedAt?: string;
    /** Where the driver last was, while on shift - null when unknown or off shift. */
    lastLocation: LocationResponse | null;
    /** Orders assigned to this driver that are not yet delivered or cancelled. */
    activeDeliveries: number;
    /** Customers' ratings of the deliveries this driver carried. */
    rating: { average: number; count: number; stars: number[] | null };
    createdAt: string;
    updatedAt: string;
}

/** A position as the API publishes it. `stale`: older than two minutes - the phone may have lost signal. */
export interface LocationResponse {
    lat: number;
    lng: number;
    heading?: number;
    speed?: number;
    accuracy?: number;
    at: string;
    stale: boolean;
}

/** `PUT /driver/me/location` */
export interface LocationInput {
    lat: number;
    lng: number;
    heading?: number;
    speed?: number;
    accuracy?: number;
}

export interface DriverDetailResponse {
    driver: DriverResponse;
}

export interface DriverListResponse {
    drivers: DriverResponse[];
    pagination: PaginationMeta;
}
