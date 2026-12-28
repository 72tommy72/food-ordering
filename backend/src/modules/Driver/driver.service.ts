import { Types } from "mongoose";
import { driverRepository } from "./driver.repository";
import { toDriverResponse } from "./driver.mapper";
import {
    DriverDetailResponse,
    DriverListResponse,
    ListDriversQuery,
    ProfileUpdateAttributes,
    UpdateMyProfileInput,
} from "./driver.types";
import { authRepository } from "../Auth/auth.repository";
import { orderRepository } from "../Order/order.repository";
import { AppError } from "../../common/errors/app-error";
import { Actor } from "../../common/types/actor";
import { recordAudit } from "../Audit/audit.service";
import { announceDriverLocation, announceOrder } from "../Realtime/realtime.events";
import { leaveRoom, rooms } from "../Realtime/realtime.hub";
import { toLocationResponse } from "./driver.mapper";
import { LocationInput, LocationResponse } from "./driver.types";
import logger from "../../utils/logger";

/**
 * Driver business layer. Knows nothing about Express and nothing about Mongoose.
 *
 * It answers two questions and no more: what is this driver's profile, and may
 * this driver be handed an order. The deliveries themselves are Order's - a
 * driver reads and moves orders through Order's service, which owns the one
 * lifecycle every order follows.
 */

type UserRef = Types.ObjectId | string;

/** A profile's load, for one driver at a time. */
async function activeCountFor(userId: UserRef): Promise<number> {
    const counts = await orderRepository.countActiveByDriver([userId]);
    return counts.get(String(userId)) ?? 0;
}

/**
 * Takes a driver off every order not yet on the road, tells everyone looking
 * at those orders, and stops the driver's sockets watching them. Answers how
 * many were released.
 */
async function releaseOpenOrders(userId: UserRef): Promise<number> {
    const orders = await orderRepository.unassignDriverFromOpenOrders(userId);
    for (const order of orders) {
        await leaveRoom(userId, rooms.order(order._id));
        await announceOrder(order, "driver_unassigned", [String(userId)]);
    }
    return orders.length;
}

/* ------------------------------------------------------------ The driver --- */

/**
 * The caller's own profile, created the first time they ask for it.
 *
 * The route admits only the `driver` role, so a profile can only ever come into
 * being for a driver account. It starts OFF shift: nobody is handed an order
 * for having logged in.
 */
export async function getMyProfile(userId: UserRef): Promise<DriverDetailResponse> {
    await driverRepository.ensureProfile(userId);
    const profile = await driverRepository.findByUserIdWithUser(userId);
    if (!profile) throw AppError.notFound("Driver not found", "DRIVER_NOT_FOUND");
    return { driver: toDriverResponse(profile, await activeCountFor(userId)) };
}

export async function updateMyProfile(
    userId: UserRef,
    input: UpdateMyProfileInput
): Promise<DriverDetailResponse> {
    const current = await driverRepository.ensureProfile(userId);

    /*
     * A deactivated driver cannot put themselves on shift. `isActive` is the
     * administrator's switch and it wins; the driver is told plainly rather
     * than allowed to go on shift and then never receive anything.
     */
    if (input.onShift === true && !current.isActive) {
        throw AppError.conflict("This driver account has been deactivated", "DRIVER_INACTIVE");
    }

    const attributes: ProfileUpdateAttributes = {};
    if (input.vehicle !== undefined) attributes.vehicle = input.vehicle;
    if (input.onShift !== undefined && input.onShift !== current.onShift) {
        attributes.onShift = input.onShift;
        attributes.shiftChangedAt = new Date();
    }

    const updated =
        Object.keys(attributes).length === 0
            ? await driverRepository.findByUserIdWithUser(userId)
            : await driverRepository.updateByUserId(userId, attributes);
    if (!updated) throw AppError.notFound("Driver not found", "DRIVER_NOT_FOUND");

    if (attributes.onShift !== undefined) {
        logger.info(`Driver ${userId} is now ${attributes.onShift ? "on" : "off"} shift`);
    }
    // Off shift, off the map.
    if (attributes.onShift === false) {
        await driverRepository.clearLocation(userId);
        updated.location = undefined;
    }
    return { driver: toDriverResponse(updated, await activeCountFor(userId)) };
}

/**
 * The driver's app reporting where it is - every few seconds while on shift.
 * Stored (only the latest), and passed live to whoever may see it: the
 * restaurants whose orders the driver carries, a customer once their order is
 * on its way, and administrators. A driver who is off shift or switched off is
 * refused, so a phone left running after the shift tracks nobody.
 */
export async function updateMyLocation(userId: string, input: LocationInput): Promise<{ location: LocationResponse; sharedWithOrders: number }> {
    const profile = await driverRepository.findByUserId(userId);
    if (profile && !profile.isActive) throw AppError.conflict("This driver account has been deactivated", "DRIVER_INACTIVE");
    const location = {
        lat: input.lat,
        lng: input.lng,
        ...(input.heading !== undefined ? { heading: input.heading } : {}),
        ...(input.speed !== undefined ? { speed: input.speed } : {}),
        ...(input.accuracy !== undefined ? { accuracy: input.accuracy } : {}),
        at: new Date(),
    };
    if (!profile?.onShift || !(await driverRepository.setLocation(userId, location))) {
        throw AppError.conflict("Go on shift to share your location", "DRIVER_OFF_SHIFT");
    }
    const orders = await orderRepository.findActiveForDriver(userId);
    await announceDriverLocation(userId, location, orders);
    return { location: toLocationResponse(location), sharedWithOrders: orders.length };
}

/* ---------------------------------------------------------- The dispatch --- */

/** The rota: who exists, who is on shift, and how much each is carrying. */
/**
 * The rota. Administrators see every profile; a vendor sees only drivers who
 * are active - the ones they could actually assign - so a courier who left the
 * role or was switched off is not listed with their contact details.
 */
export async function listDrivers(query: ListDriversQuery, viewer?: Actor): Promise<DriverListResponse> {
    const page = await driverRepository.findPage(viewer?.role === "vendor" ? { ...query, isActive: true } : query);

    const ids = page.items.map((profile) =>
        String((profile.userId as { _id?: unknown })._id ?? profile.userId)
    );
    const loads = await orderRepository.countActiveByDriver(ids);

    return {
        drivers: page.items.map((profile, index) =>
            toDriverResponse(profile, loads.get(ids[index] ?? "") ?? 0, { withLocation: viewer?.role !== "vendor" })
        ),
        pagination: page.meta,
    };
}

/**
 * The administrator's switch.
 *
 * The user must exist AND hold the driver role - a profile is never created for
 * anybody else, however the request is phrased. Somebody who holds no profile
 * yet (a driver who has not opened the app) gets one, so a new driver can be
 * deactivated before they ever go on shift.
 */
export async function setDriverActive(
    actor: Actor,
    userId: string,
    isActive: boolean
): Promise<DriverDetailResponse> {
    const user = await authRepository.findById(userId);
    if (!user || user.role !== "driver") throw AppError.notFound("Driver not found", "DRIVER_NOT_FOUND");

    await driverRepository.ensureProfile(userId);
    const updated = await driverRepository.setActive(userId, isActive);
    if (!updated) throw AppError.notFound("Driver not found", "DRIVER_NOT_FOUND");
    const released = isActive ? 0 : await releaseOpenOrders(userId);

    await recordAudit(actor, isActive ? "driver.activate" : "driver.deactivate", "driver", userId, [
        "isActive",
        ...(isActive ? [] : ["onShift"]),
    ]);
    if (released) logger.info(`Driver ${userId} taken off ${released} order(s) not yet on the road`);
    logger.info(`Driver ${userId} ${isActive ? "activated" : "deactivated"}`);
    return { driver: toDriverResponse(updated, await activeCountFor(userId)) };
}

/**
 * Whether an order may be handed to this driver right now - asked by Order's
 * service at the moment of assignment.
 *
 * Three refusals, each its own code so a dispatcher knows which switch to look
 * at: not a driver at all (404, the same as nonexistent), deactivated by an
 * administrator (409 DRIVER_INACTIVE), off shift by their own hand (409
 * DRIVER_OFF_SHIFT). The role is read LIVE from the user rather than trusted
 * from the profile, so an account moved out of the driver role stops being
 * assignable at once, whatever its profile still says.
 */
export async function resolveAssignableDriver(driverId: string): Promise<{ id: string; name: string }> {
    const user = await authRepository.findById(driverId);
    if (!user || user.role !== "driver") throw AppError.notFound("Driver not found", "DRIVER_NOT_FOUND");

    const profile = await driverRepository.findByUserId(driverId);
    if (!profile || !profile.isActive) {
        throw AppError.conflict("This driver is not active", "DRIVER_INACTIVE");
    }
    if (!profile.onShift) {
        throw AppError.conflict("This driver is not on shift", "DRIVER_OFF_SHIFT");
    }

    return { id: String(user._id), name: user.userName };
}

/**
 * Called when an account leaves the driver role. The profile is kept - orders
 * still name it - but it is switched off and taken off shift so the rota does
 * not offer a courier who is no longer one.
 */
export async function withdrawDriver(userId: UserRef): Promise<void> {
    const existing = await driverRepository.findByUserId(userId);
    if (!existing) return;
    await driverRepository.setActive(userId, false);
    const released = await releaseOpenOrders(userId);
    logger.info(`Driver profile for ${userId} withdrawn: account left the driver role (${released} open order(s) released)`);
}
