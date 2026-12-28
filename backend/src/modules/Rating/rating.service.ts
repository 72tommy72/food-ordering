import { Types } from "mongoose";
import { ratingRepository, RatingRecord } from "./rating.repository";
import { RatingTarget } from "./rating.model";
import { orderRepository, OrderRecord } from "../Order/order.repository";
import { assignmentOf } from "../Order/order.staffing";
import { branchScope } from "../Restaurant/restaurant.service";
import { restaurantRepository } from "../Restaurant/restaurant.repository";
import { driverRepository } from "../Driver/driver.repository";
import { authRepository } from "../Auth/auth.repository";
import { recordAudit } from "../Audit/audit.service";
import { AppError } from "../../common/errors/app-error";
import { Actor } from "../../common/types/actor";

/**
 * Ratings between the three sides of an order.
 *
 * Each side rates the other two, once, after the order is delivered: the
 * customer the restaurant and the driver, the restaurant the customer and the
 * driver, the driver the customer and the restaurant. Nobody sees the other
 * side's words before writing their own - that is the whole point of a mutual
 * rating, and it is enforced here rather than in the screens.
 *
 * Scores are folded into the aggregates the app already shows: the restaurant's
 * service rating, the driver's profile, and the customer's own record (what a
 * restaurant or a driver sees before taking their order).
 */

const ORDER_NOT_FOUND = () => AppError.notFound("Order not found", "ORDER_NOT_FOUND");
const WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

export interface RatingInput {
    /** The restaurant's food and service, 1..5. */
    restaurant?: number;
    /** The driver who carried it, 1..5. */
    driver?: number;
    /** The customer, 1..5 - what a restaurant or a driver gives. */
    customer?: number;
    comment?: string;
}

export interface RatingView {
    target: RatingTarget;
    score: number;
    comment: string | null;
    at: string;
    /** Who wrote it, shown to the other side only once both have written. */
    byRole: string;
}

export interface OrderRatingsResponse {
    /** What the caller wrote, if anything. */
    mine: RatingView[];
    /** The other sides' ratings - null until the caller has written their own. */
    theirs: RatingView[] | null;
    /** The caller may still rate this order. */
    canRate: boolean;
    /** Why not, when they cannot. */
    reason?: string;
    /** Until when the order can be rated. */
    until: string | null;
}

/** Who is on the other side of this order, and what they are called. */
interface Parties {
    customerId: string;
    restaurantId: string;
    driverId: string | null;
}

function partiesOf(order: OrderRecord): Parties {
    // The lead driver, or any driver who accepted a place on a multi-driver delivery.
    const accepted = (order.driverAssignments ?? []).find((a) => a.status === "accepted");
    const driverId = order.delivery?.driverId ? String(order.delivery.driverId) : accepted ? String(accepted.driverId) : null;
    return { customerId: String(order.userId), restaurantId: String(order.restaurantId), driverId };
}

/** The order, if this actor is one of its sides. Anything else answers 404, like every other read. */
async function reachableOrder(actor: Actor, orderId: string): Promise<OrderRecord> {
    const order = await orderRepository.findById(orderId);
    if (!order) throw ORDER_NOT_FOUND();
    const parties = partiesOf(order);
    if (actor.role === "customer" && parties.customerId === actor.id) return order;
    if (actor.role === "driver" && (parties.driverId === actor.id || assignmentOf(order, actor.id)?.status === "accepted")) return order;
    if (actor.role === "vendor" || actor.role === "admin") {
        const reach = await branchScope(actor, "operate");
        if (actor.role === "admin" || reach === undefined || reach.includes(String(order.branchId))) return order;
    }
    throw ORDER_NOT_FOUND();
}

/** Which targets this role may rate on this order. */
function targetsFor(actor: Actor, parties: Parties): RatingTarget[] {
    switch (actor.role) {
        case "customer":
            return parties.driverId ? ["restaurant", "driver"] : ["restaurant"];
        case "vendor":
            return parties.driverId ? ["customer", "driver"] : ["customer"];
        case "driver":
            return ["customer", "restaurant"];
        case "admin":
            return [];
        default:
            return [];
    }
}

const targetIdOf = (target: RatingTarget, parties: Parties): string => {
    if (target === "restaurant") return parties.restaurantId;
    if (target === "driver") return parties.driverId ?? parties.customerId;
    return parties.customerId;
};

/** When the order can no longer be rated: 14 days after it was handed over. */
function ratingDeadline(order: OrderRecord): Date | null {
    const at = order.delivery?.deliveredAt ?? order.timeline?.find((t) => t.status === "delivered")?.at;
    return at ? new Date(new Date(at).getTime() + WINDOW_MS) : null;
}

const average = (scores: number[]): number => (scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0);
const starsOf = (scores: number[]): number[] => [1, 2, 3, 4, 5].map((n) => scores.filter((s) => s === n).length);

/**
 * Recomputes what the platform shows from the ratings themselves, so a rating
 * is never a running total that a retry can inflate.
 */
export async function refreshAggregates(parties: Parties): Promise<void> {
    const [restaurantScores, driverScores, customerScores] = await Promise.all([
        ratingRepository.scoresFor("restaurant", parties.restaurantId),
        parties.driverId ? ratingRepository.scoresFor("driver", parties.driverId) : Promise.resolve<number[]>([]),
        ratingRepository.scoresFor("customer", parties.customerId),
    ]);
    if (restaurantScores.length) {
        await restaurantRepository.setServiceRating(parties.restaurantId, average(restaurantScores), restaurantScores.length, starsOf(restaurantScores));
    }
    if (parties.driverId && driverScores.length) {
        await driverRepository.setRating(parties.driverId, average(driverScores), driverScores.length, starsOf(driverScores));
    }
    if (customerScores.length) {
        await authRepository.setRating(parties.customerId, average(customerScores), customerScores.length);
    }
}

const toView = (row: RatingRecord): RatingView => ({
    target: row.target,
    score: row.score,
    comment: row.comment ?? null,
    at: new Date(row.at).toISOString(),
    byRole: String(row.byRole),
});

/** Writes the caller's ratings for one order - once per side. */
export async function submitRatings(actor: Actor, orderId: string, input: RatingInput): Promise<{ message: string; ratings: OrderRatingsResponse }> {
    const order = await reachableOrder(actor, orderId);
    if (order.orderStatus !== "delivered") throw AppError.conflict("Only a delivered order can be rated", "ORDER_NOT_RATEABLE");

    const deadline = ratingDeadline(order);
    if (deadline && Date.now() > deadline.getTime()) throw AppError.conflict("The time to rate this order has passed", "ORDER_NOT_RATEABLE");

    const parties = partiesOf(order);
    const allowed = targetsFor(actor, parties);
    const wanted = (["restaurant", "driver", "customer"] as RatingTarget[]).filter((target) => input[target] !== undefined);
    if (wanted.length === 0) throw new AppError("Validation failed", 422, "VALIDATION_ERROR", [{ field: "score", message: "Rate at least one side" }]);
    const notAllowed = wanted.filter((target) => !allowed.includes(target));
    if (notAllowed.length) {
        throw new AppError("Validation failed", 422, "VALIDATION_ERROR", notAllowed.map((target) => ({ field: target, message: `You cannot rate the ${target} on this order` })));
    }

    // Only the four account roles write here - the platform itself never rates.
    if (actor.role === "system") throw AppError.forbidden("Only the sides of an order can rate it", "FORBIDDEN");
    const byRole = actor.role;
    const comment = input.comment?.trim() || undefined;
    const at = new Date();
    const rows = wanted.map((target) => ({
        orderId: order._id,
        restaurantId: order.restaurantId,
        branchId: order.branchId,
        byId: new Types.ObjectId(actor.id),
        byRole,
        target,
        targetId: new Types.ObjectId(targetIdOf(target, parties)),
        score: input[target]!,
        ...(comment ? { comment } : {}),
        at,
    }));
    const written = await ratingRepository.createMany(rows);
    if (written === 0) throw AppError.conflict("You have already rated this order", "ALREADY_RATED");

    await refreshAggregates(parties);
    await recordAudit(actor, "order.rated", "order", orderId, wanted.map((t) => `rating.${t}`));
    return { message: "Thanks for your rating", ratings: await ratingsOf(actor, order) };
}

async function ratingsOf(actor: Actor, order: OrderRecord): Promise<OrderRatingsResponse> {
    const [mine, all] = await Promise.all([ratingRepository.bySide(order._id, actor.id), ratingRepository.forOrder(order._id)]);
    const mineTargets = new Set(mine.map((r) => r.target));
    const theirs = mine.length === 0 ? null : all.filter((r) => String(r.byId) !== actor.id);
    const deadline = ratingDeadline(order);
    const open = order.orderStatus === "delivered" && (!deadline || Date.now() <= deadline.getTime());
    const parties = partiesOf(order);
    const left = targetsFor(actor, parties).filter((t) => !mineTargets.has(t));
    return {
        mine: mine.map(toView),
        theirs: theirs?.map(toView) ?? null,
        canRate: open && left.length > 0,
        ...(open && left.length === 0 ? { reason: "You have rated this order" } : {}),
        ...(!open && order.orderStatus !== "delivered" ? { reason: "The order is not delivered yet" } : {}),
        ...(!open && order.orderStatus === "delivered" ? { reason: "The time to rate this order has passed" } : {}),
        until: deadline ? deadline.toISOString() : null,
    };
}

/** What this caller may see of an order's ratings: their own always, the others only after they wrote theirs. */
export async function getRatings(actor: Actor, orderId: string): Promise<{ ratings: OrderRatingsResponse }> {
    const order = await reachableOrder(actor, orderId);
    return { ratings: await ratingsOf(actor, order) };
}

/** The written comments about one restaurant or driver, for the public cards. */
export async function recentComments(target: RatingTarget, targetId: string, limit = 5) {
    const rows = await ratingRepository.commentsFor(target, targetId, limit);
    return rows.map((row) => ({ score: row.score, comment: row.comment, at: new Date(row.at).toISOString() }));
}
