import { publish, rooms } from "./realtime.hub";
import { orderNumberOf, expectedAt } from "../Order/order.mapper";
import type { OrderRecord } from "../Order/order.repository";
import { restaurantTeamOfBranch } from "../Restaurant/restaurant.owner";
import logger from "../../utils/logger";

/**
 * What a screen showing an order needs to know that it changed - small on
 * purpose: a client that wants the whole order fetches it (it has the id), so
 * the event never carries more than every one of its listeners may see.
 */
export interface OrderSignal {
    orderId: string;
    orderNumber: string;
    event: string;
    orderStatus: string;
    paymentStatus: string;
    fulfillment: string;
    branchId: string;
    driverId: string | null;
    estimatedDeliveryAt: string;
    at: string;
}

export const orderSignal = (order: OrderRecord, event: string): OrderSignal => ({
    orderId: String(order._id),
    orderNumber: orderNumberOf(order),
    event,
    orderStatus: order.orderStatus,
    paymentStatus: order.paymentStatus,
    fulfillment: order.fulfillment ?? "delivery",
    branchId: String(order.branchId),
    driverId: order.delivery?.driverId ? String(order.delivery.driverId) : null,
    estimatedDeliveryAt: expectedAt(order).toISOString(),
    at: (order.updatedAt ?? new Date()).toISOString(),
});

export interface LocationSignal {
    orderId: string | null;
    driverId: string;
    lat: number;
    lng: number;
    heading?: number;
    speed?: number;
    at: string;
}

/**
 * `driver.location` for each order the driver is carrying: to the
 * restaurant's owner and staff while the order is active, and to the customer only once
 * it is on its way (out_for_delivery) - before that the driver's whereabouts
 * are nobody's business but dispatch's. Administrators get every update, once.
 * Never throws.
 */
export async function announceDriverLocation(
    driverId: string,
    location: { lat: number; lng: number; heading?: number; speed?: number; at: Date },
    orders: Array<Pick<OrderRecord, "_id" | "userId" | "branchId" | "orderStatus">>
): Promise<void> {
    try {
        const point = { driverId, lat: location.lat, lng: location.lng, ...(location.heading !== undefined ? { heading: location.heading } : {}), ...(location.speed !== undefined ? { speed: location.speed } : {}), at: location.at.toISOString() };
        const teams = new Map<string, string[]>();
        for (const order of orders) {
            const branch = String(order.branchId);
            if (!teams.has(branch)) teams.set(branch, await restaurantTeamOfBranch(branch));
            publish(
                [...(teams.get(branch) ?? []).map((member) => rooms.user(member)), order.orderStatus === "out_for_delivery" ? rooms.user(order.userId) : null],
                "driver.location",
                { orderId: String(order._id), ...point } satisfies LocationSignal
            );
        }
        publish([rooms.admins], "driver.location", { orderId: orders.length === 1 ? String(orders[0]._id) : null, ...point } satisfies LocationSignal);
    } catch (error) {
        logger.warn(`Realtime location for driver ${driverId} failed: ${(error as Error).message}`);
    }
}

/**
 * `order.updated` to everyone looking at the order: its customer, the
 * restaurant's owner and staff, the assigned driver, anyone watching the order's room,
 * and administrators. `alsoTo` adds people who just stopped being involved (a
 * driver taken off the order) so their screen drops it. Never throws.
 */
export async function announceOrder(order: OrderRecord, event: string, alsoTo: string[] = []): Promise<void> {
    try {
        const team = await restaurantTeamOfBranch(String(order.branchId));
        publish(
            [
                rooms.order(order._id),
                rooms.user(order.userId),
                ...team.map((member) => rooms.user(member)),
                order.delivery?.driverId ? rooms.user(order.delivery.driverId) : null,
                ...alsoTo.map((id) => rooms.user(id)),
                rooms.admins,
            ],
            "order.updated",
            orderSignal(order, event)
        );
    } catch (error) {
        logger.warn(`Realtime announcement for order ${order._id} (${event}) failed: ${(error as Error).message}`);
    }
}
