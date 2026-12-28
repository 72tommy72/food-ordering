import { TRANSITIONS, isTransition, mayMove, nextStatusesFor } from "../../src/modules/Order/order.lifecycle";

/** The lifecycle table, and who may make each move. */

describe("order lifecycle", () => {
    it("has exactly the agreed transitions", () => {
        expect(TRANSITIONS).toEqual({
            pending: ["processing", "cancelled"],
            processing: ["ready", "out_for_delivery", "delivered", "cancelled"],
            ready: ["out_for_delivery", "delivered", "cancelled"],
            out_for_delivery: ["delivered", "cancelled"],
            delivered: [],
            cancelled: [],
        });
        expect(isTransition("pending", "delivered")).toBe(false);
        expect(isTransition("delivered", "cancelled")).toBe(false);
    });

    it("lets a customer only withdraw a pending order", () => {
        expect(mayMove("customer", "pending", "cancelled")).toBe(true);
        expect(mayMove("customer", "processing", "cancelled")).toBe(false);
        expect(mayMove("customer", "pending", "processing")).toBe(false);
    });

    it("lets a restaurant run the order but not cancel a run already on the road", () => {
        expect(mayMove("vendor", "pending", "processing")).toBe(true);
        expect(mayMove("vendor", "processing", "delivered")).toBe(true);
        expect(mayMove("vendor", "out_for_delivery", "delivered")).toBe(true);
        expect(mayMove("vendor", "out_for_delivery", "cancelled")).toBe(false);
        expect(mayMove("admin", "out_for_delivery", "cancelled")).toBe(true);
    });

    it("lets a driver only pick up and deliver", () => {
        expect(mayMove("driver", "processing", "out_for_delivery")).toBe(true);
        expect(mayMove("driver", "out_for_delivery", "delivered")).toBe(true);
        expect(mayMove("driver", "pending", "processing")).toBe(false);
        expect(mayMove("driver", "processing", "cancelled")).toBe(false);
    });

    it("offers 'out for delivery' only once a driver is on the order", () => {
        expect(nextStatusesFor("vendor", { orderStatus: "processing" })).toEqual(["ready", "delivered", "cancelled"]);
        expect(nextStatusesFor("vendor", { orderStatus: "processing", delivery: {} })).toEqual(["ready", "out_for_delivery", "delivered", "cancelled"]);
        expect(nextStatusesFor("driver", { orderStatus: "ready", delivery: {} })).toEqual(["out_for_delivery"]);
        expect(nextStatusesFor("driver", { orderStatus: "processing", delivery: {} })).toEqual(["out_for_delivery"]);
        expect(nextStatusesFor("customer", { orderStatus: "processing" })).toEqual([]);
        expect(nextStatusesFor("admin", { orderStatus: "delivered" })).toEqual([]);
    });

    it("never offers 'out for delivery' on a pickup order", () => {
        expect(nextStatusesFor("vendor", { orderStatus: "ready", fulfillment: "pickup", delivery: {} })).toEqual(["delivered", "cancelled"]);
        expect(nextStatusesFor("admin", { orderStatus: "processing", fulfillment: "pickup" })).toEqual(["ready", "delivered", "cancelled"]);
    });
});
