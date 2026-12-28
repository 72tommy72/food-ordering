import { answerAssignment, closeOpenPlaces, dropAssignment, isStaffed, planAssignments, staffingOf } from "../../src/modules/Order/order.staffing";
import type { IDriverAssignment } from "../../src/modules/Order/order.model";

/**
 * The rule that closes a delivery to further drivers, on its own: who holds a
 * place, when the order is full, and what the next list looks like after an
 * offer, an answer or a withdrawal.
 */

const at = new Date("2026-12-24T10:00:00.000Z");
const driver = (id: string, status: IDriverAssignment["status"]): IDriverAssignment => ({
    driverId: id as unknown as IDriverAssignment["driverId"],
    driverName: `driver ${id}`,
    status,
    at,
    assignedBy: "vendor",
});

describe("who is on a delivery", () => {
    it("needs one driver unless the restaurant says otherwise, and counts what each one answered", () => {
        expect(staffingOf({})).toMatchObject({ required: 1, accepted: 0, placesLeft: 1, staffed: false });
        const two = staffingOf({ driversRequired: 2, driverAssignments: [driver("a", "accepted"), driver("b", "offered"), driver("c", "rejected")] });
        expect(two).toMatchObject({ required: 2, accepted: 1, offered: 1, rejected: 1, placesLeft: 1, staffed: false, awaitingAnswer: true });
    });

    it("is staffed the moment enough drivers accepted, and not before", () => {
        const list = [driver("a", "accepted"), driver("b", "accepted")];
        expect(isStaffed({ driversRequired: 2, driverAssignments: list.slice(0, 1) })).toBe(false);
        expect(isStaffed({ driversRequired: 2, driverAssignments: list })).toBe(true);
        // One driver, one place: accepted closes it.
        expect(isStaffed({ driverAssignments: [driver("a", "accepted")] })).toBe(true);
    });

    it("counts the lead driver on orders written before a delivery could need more than one", () => {
        expect(staffingOf({ delivery: { driverId: "a" } })).toMatchObject({ accepted: 1, staffed: true });
        // Not twice, when the lead is also in the list.
        expect(staffingOf({ delivery: { driverId: "a" }, driverAssignments: [driver("a", "accepted")] })).toMatchObject({ accepted: 1 });
    });
});

describe("the next list", () => {
    it("offers to new drivers, keeps an accepted place, and withdraws an offer nobody wants", () => {
        const existing = [driver("a", "accepted"), driver("b", "offered")];
        const next = planAssignments(existing, [{ driverId: "a", driverName: "driver a" }, { driverId: "c", driverName: "driver c" }], at, "vendor");
        expect(next.map((a) => `${a.driverId}:${a.status}`)).toEqual(["a:accepted", "b:cancelled", "c:offered"]);
    });

    it("offers it again to a driver who turned it down", () => {
        const next = planAssignments([driver("a", "rejected")], [{ driverId: "a", driverName: "driver a" }], at, "vendor");
        expect(next).toHaveLength(1);
        expect(next[0]).toMatchObject({ status: "offered", respondedAt: undefined });
    });

    it("answers one driver's place, and closes every other open one when the last place is filled", () => {
        const asked = [driver("a", "offered"), driver("b", "offered"), driver("c", "offered")];
        const accepted = answerAssignment(asked, "a", "accepted", at);
        expect(accepted.find((x) => String(x.driverId) === "a")).toMatchObject({ status: "accepted", respondedAt: at });
        const closed = closeOpenPlaces(accepted, "a");
        expect(closed.map((x) => `${x.driverId}:${x.status}`)).toEqual(["a:accepted", "b:cancelled", "c:cancelled"]);
    });

    it("takes one driver off without touching the others", () => {
        const next = dropAssignment([driver("a", "accepted"), driver("b", "offered"), driver("c", "rejected")], "a");
        expect(next.map((x) => `${x.driverId}:${x.status}`)).toEqual(["a:cancelled", "b:offered", "c:rejected"]);
    });
});
