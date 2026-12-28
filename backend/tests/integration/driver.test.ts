import request from "supertest";
import app from "../../src/app";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import { AuditEvent } from "../../src/modules/Audit/audit.model";
import { resolveAssignableDriver } from "../../src/modules/Driver/driver.service";
import { makeAuthedUser, makeUser } from "../helpers/factories";

/**
 * The driver's own profile and shift, the dispatch rota, the administrator's
 * activation switch, and the one question Order asks: may this driver be handed
 * an order right now.
 */

describe("GET /driver/me", () => {
    it("creates the profile on first request, off shift", async () => {
        const { auth, user } = await makeAuthedUser({ role: "driver" });

        const res = await request(app).get("/driver/me").set("Authorization", auth);

        expect(res.status).toBe(200);
        expect(res.body.driver).toMatchObject({ userId: String(user._id), isActive: true, onShift: false, activeDeliveries: 0 });
        expect(await DriverProfile.countDocuments({ userId: user._id })).toBe(1);
        expect(JSON.stringify(res.body)).not.toContain("password");
    });

    it("is for drivers only", async () => {
        const customer = await makeAuthedUser();
        const vendor = await makeAuthedUser({ role: "vendor" });
        expect((await request(app).get("/driver/me").set("Authorization", customer.auth)).status).toBe(403);
        expect((await request(app).get("/driver/me").set("Authorization", vendor.auth)).status).toBe(403);
        expect(await DriverProfile.countDocuments({})).toBe(0);
    });

    it("never creates two profiles for two simultaneous first requests", async () => {
        const { auth, user } = await makeAuthedUser({ role: "driver" });
        await Promise.all([
            request(app).get("/driver/me").set("Authorization", auth),
            request(app).get("/driver/me").set("Authorization", auth),
        ]);
        expect(await DriverProfile.countDocuments({ userId: user._id })).toBe(1);
    });
});

describe("PATCH /driver/me", () => {
    it("goes on shift and sets the vehicle", async () => {
        const { auth } = await makeAuthedUser({ role: "driver" });
        const res = await request(app).patch("/driver/me").set("Authorization", auth).send({ onShift: true, vehicle: "car" });

        expect(res.status).toBe(200);
        expect(res.body.driver).toMatchObject({ onShift: true, vehicle: "car" });
        expect(res.body.driver.shiftChangedAt).toEqual(expect.any(String));
    });

    it("rejects an unknown vehicle and an empty body", async () => {
        const { auth } = await makeAuthedUser({ role: "driver" });
        expect((await request(app).patch("/driver/me").set("Authorization", auth).send({ vehicle: "tank" })).status).toBe(422);
        expect((await request(app).patch("/driver/me").set("Authorization", auth).send({})).status).toBe(422);
    });

    it("refuses to go on shift once an administrator has deactivated the driver", async () => {
        const { auth, user } = await makeAuthedUser({ role: "driver" });
        await DriverProfile.create({ userId: user._id, isActive: false, onShift: false });

        const res = await request(app).patch("/driver/me").set("Authorization", auth).send({ onShift: true });

        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe("DRIVER_INACTIVE");
    });
});

describe("GET /driver - the rota", () => {
    it("lists on-shift drivers first, for admins and vendors", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const vendor = await makeAuthedUser({ role: "vendor" });
        const off = await makeUser({ role: "driver", userName: "offshift" });
        const on = await makeUser({ role: "driver", userName: "onshift" });
        await DriverProfile.create({ userId: off._id, isActive: true, onShift: false });
        await DriverProfile.create({ userId: on._id, isActive: true, onShift: true });

        for (const auth of [admin.auth, vendor.auth]) {
            const res = await request(app).get("/driver").set("Authorization", auth);
            expect(res.status).toBe(200);
            expect(res.body.drivers.map((d: { userName: string }) => d.userName)).toEqual(["onshift", "offshift"]);
        }

        const onlyOn = await request(app).get("/driver?onShift=true").set("Authorization", admin.auth);
        expect(onlyOn.body.drivers).toHaveLength(1);
    });

    it("is closed to customers and drivers", async () => {
        const customer = await makeAuthedUser();
        const driver = await makeAuthedUser({ role: "driver" });
        expect((await request(app).get("/driver").set("Authorization", customer.auth)).status).toBe(403);
        expect((await request(app).get("/driver").set("Authorization", driver.auth)).status).toBe(403);
    });
});

describe("PATCH /driver/:id/active", () => {
    it("deactivates (taking the driver off shift) and records the fields changed", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const driver = await makeUser({ role: "driver" });
        await DriverProfile.create({ userId: driver._id, isActive: true, onShift: true });

        const res = await request(app)
            .patch(`/driver/${driver._id}/active`)
            .set("Authorization", admin.auth)
            .send({ isActive: false });

        expect(res.status).toBe(200);
        expect(res.body.driver).toMatchObject({ isActive: false, onShift: false });
        const event = await AuditEvent.findOne({ entity: "driver", entityId: String(driver._id) }).lean();
        expect(event).toMatchObject({ action: "driver.deactivate", fields: ["isActive", "onShift"] });
    });

    it("creates the profile for a driver who never opened the app", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const driver = await makeUser({ role: "driver" });

        const res = await request(app)
            .patch(`/driver/${driver._id}/active`)
            .set("Authorization", admin.auth)
            .send({ isActive: false });

        expect(res.status).toBe(200);
        expect(await DriverProfile.countDocuments({ userId: driver._id })).toBe(1);
    });

    it("answers 404 for a user who is not a driver, and creates nothing", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const customer = await makeUser();

        const res = await request(app)
            .patch(`/driver/${customer._id}/active`)
            .set("Authorization", admin.auth)
            .send({ isActive: true });

        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe("DRIVER_NOT_FOUND");
        expect(await DriverProfile.countDocuments({})).toBe(0);
    });

    it("is for administrators only", async () => {
        const vendor = await makeAuthedUser({ role: "vendor" });
        const driver = await makeUser({ role: "driver" });
        const res = await request(app)
            .patch(`/driver/${driver._id}/active`)
            .set("Authorization", vendor.auth)
            .send({ isActive: false });
        expect(res.status).toBe(403);
    });
});

describe("resolveAssignableDriver - three distinct refusals", () => {
    it("404 for a non-driver", async () => {
        const customer = await makeUser();
        await expect(resolveAssignableDriver(String(customer._id))).rejects.toMatchObject({ statusCode: 404, code: "DRIVER_NOT_FOUND" });
    });

    it("409 DRIVER_INACTIVE for a deactivated driver (or one with no profile)", async () => {
        const noProfile = await makeUser({ role: "driver" });
        await expect(resolveAssignableDriver(String(noProfile._id))).rejects.toMatchObject({ code: "DRIVER_INACTIVE" });

        const inactive = await makeUser({ role: "driver" });
        await DriverProfile.create({ userId: inactive._id, isActive: false, onShift: true });
        await expect(resolveAssignableDriver(String(inactive._id))).rejects.toMatchObject({ code: "DRIVER_INACTIVE" });
    });

    it("409 DRIVER_OFF_SHIFT for an active driver off shift", async () => {
        const driver = await makeUser({ role: "driver" });
        await DriverProfile.create({ userId: driver._id, isActive: true, onShift: false });
        await expect(resolveAssignableDriver(String(driver._id))).rejects.toMatchObject({ code: "DRIVER_OFF_SHIFT" });
    });

    it("answers the driver's id and name when assignable", async () => {
        const driver = await makeUser({ role: "driver", userName: "readyrider" });
        await DriverProfile.create({ userId: driver._id, isActive: true, onShift: true });
        await expect(resolveAssignableDriver(String(driver._id))).resolves.toEqual({ id: String(driver._id), name: "readyrider" });
    });
});

describe("GET /audit", () => {
    it("is for administrators only and filters by entity", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const vendor = await makeAuthedUser({ role: "vendor" });
        const driver = await makeUser({ role: "driver" });
        await request(app).patch(`/driver/${driver._id}/active`).set("Authorization", admin.auth).send({ isActive: false });

        expect((await request(app).get("/audit").set("Authorization", vendor.auth)).status).toBe(403);

        const res = await request(app).get("/audit?entity=driver").set("Authorization", admin.auth);
        expect(res.status).toBe(200);
        expect(res.body.events).toHaveLength(1);
        expect(res.body.events[0]).toMatchObject({ entity: "driver", entityId: String(driver._id), actorRole: "admin" });

        const none = await request(app).get("/audit?entity=product").set("Authorization", admin.auth);
        expect(none.body.events).toHaveLength(0);
    });
});
