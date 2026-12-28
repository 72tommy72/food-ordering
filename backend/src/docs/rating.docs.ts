import { failure, op } from "./builder";

const ratingExample = {
    mine: [{ target: "restaurant", score: 5, comment: "Arrived hot", at: "2026-12-24T12:10:00.000Z", byRole: "customer" }],
    theirs: null,
    canRate: false,
    reason: "You have rated this order",
    until: "2027-01-07T12:10:00.000Z",
};

const notFound = failure("ORDER_NOT_FOUND - not an order of yours", "ORDER_NOT_FOUND", "Order not found");

export const ratingDocs = {
    "/rating/orders/{id}": {
        get: op({
            tag: "Ratings",
            summary: "The ratings of one order",
            description:
                "The caller's own ratings always. The other sides' ratings only once the caller has written theirs - a mutual rating " +
                "nobody can read before answering. `theirs` is null until then.",
            roles: ["customer", "vendor", "driver", "admin"],
            params: [{ name: "id" }],
            ok: { description: "Own ratings, and the others' once written", example: { ratings: ratingExample } },
            errors: { 404: notFound },
        }),
        post: op({
            tag: "Ratings",
            summary: "Rate the other sides of an order",
            description:
                "Every side rates the other two, once, after the order is delivered and within 14 days of the hand-over: the customer " +
                "rates the restaurant and the driver, the restaurant the customer and the driver, the driver the customer and the " +
                "restaurant. One to five stars each, one optional comment for the whole thing. A second attempt answers 409 ALREADY_RATED; " +
                "rating a side that is not the caller's to rate answers 422.",
            roles: ["customer", "vendor", "driver", "admin"],
            params: [{ name: "id" }],
            body: { example: { restaurant: 5, driver: 4, comment: "Arrived hot" } },
            ok: { description: "The ratings as they now stand", example: { message: "Thanks for your rating", ratings: ratingExample } },
            errors: {
                404: notFound,
                409: failure("ORDER_NOT_RATEABLE (not delivered, or past the window) / ALREADY_RATED", "ALREADY_RATED", "You have already rated this order"),
                422: failure("VALIDATION_ERROR - a score out of range, or a side the caller cannot rate", "VALIDATION_ERROR", "You cannot rate the driver on this order"),
            },
        }),
    },
};
