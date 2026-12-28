import { DriverProfileRecord, DriverUserRef } from "./driver.repository";
import { DriverResponse, LocationResponse } from "./driver.types";
import type { DriverLocation } from "./driver.model";

/** A location older than this is shown as `stale`: the phone may have lost signal. */
export const STALE_AFTER_MS = 2 * 60_000;

export const toLocationResponse = (location: DriverLocation, now = new Date()): LocationResponse => ({
    lat: location.lat,
    lng: location.lng,
    ...(location.heading !== undefined ? { heading: location.heading } : {}),
    ...(location.speed !== undefined ? { speed: location.speed } : {}),
    ...(location.accuracy !== undefined ? { accuracy: location.accuracy } : {}),
    at: location.at.toISOString(),
    stale: now.getTime() - location.at.getTime() > STALE_AFTER_MS,
});

const isPopulatedUser = (value: DriverProfileRecord["userId"]): value is DriverUserRef =>
    typeof value === "object" && value !== null && "userName" in value;

/**
 * A profile as the API publishes it. The profile's own `_id` never leaves the
 * server: every client addresses a driver by their user id.
 */
/**
 * `withLocation: false` hides where the driver is - for a vendor's rota: a
 * restaurant sees a driver's position only on the orders the driver carries
 * for it (tracking), never everyone's all the time.
 */
export const toDriverResponse = (profile: DriverProfileRecord, activeDeliveries: number, options: { withLocation?: boolean } = {}): DriverResponse => {
    const user = isPopulatedUser(profile.userId) ? profile.userId : null;
    return {
        userId: String(user ? user._id : profile.userId),
        userName: user?.userName ?? null,
        email: user?.email ?? null,
        ...(user?.phone ? { phone: user.phone } : {}),
        isActive: profile.isActive,
        onShift: profile.onShift,
        ...(profile.vehicle ? { vehicle: profile.vehicle } : {}),
        ...(profile.shiftChangedAt ? { shiftChangedAt: profile.shiftChangedAt.toISOString() } : {}),
        lastLocation: options.withLocation !== false && profile.onShift && profile.location ? toLocationResponse(profile.location) : null,
        activeDeliveries,
        rating: { average: profile.ratingAverage ?? 0, count: profile.ratingCount ?? 0, stars: profile.ratingStars?.length === 5 ? [...profile.ratingStars] : null },
        createdAt: profile.createdAt.toISOString(),
        updatedAt: profile.updatedAt.toISOString(),
    };
};
