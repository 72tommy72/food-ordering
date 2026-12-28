import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { AuditEvent } from "../../src/modules/Audit/audit.model";
import { DeliveryZone } from "../../src/modules/Delivery/delivery.model";
import { PlatformSettings } from "../../src/modules/Settings/settings.model";
import { assertPlatformAcceptingOrders } from "../../src/modules/Settings/settings.service";
import { makeAuthedUser, makeBranch, makeZone } from "../helpers/factories";

/**
 * Platform settings (currency, the ordering brake, the clock) and delivery
 * zones with the quote every checkout will price its delivery from.
 */

describe("GET /settings", () => {
    it("is public and creates the defaults on first read, once", async () => {
        const [a, b] = await Promise.all([request(app).get("/settings"), request(app).get("/settings")]);
        expect(a.status).toBe(200);
        expect(b.status).toBe(200);
        expect(a.body.settings).toMatchObject({ currency: "EGP", isAcceptingOrders: true, timezone: "Africa/Cairo" });
        expect(await PlatformSettings.countDocuments({})).toBe(1);
    });
});

describe("PATCH /settings", () => {
    it("changes currency and the brake, and records field names only", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const res = await request(app)
            .patch("/settings")
            .set("Authorization", admin.auth)
            .send({ currency: "usd", isAcceptingOrders: false });

        expect(res.status).toBe(200);
        expect(res.body.settings).toMatchObject({ currency: "USD", isAcceptingOrders: false });

        const event = await AuditEvent.findOne({ entity: "settings" }).lean();
        expect(event).toMatchObject({ action: "settings.update", fields: ["currency", "isAcceptingOrders"] });
        expect(JSON.stringify(event)).not.toContain("USD");
    });

    it("pauses ordering platform-wide with 409 ORDERING_PAUSED", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        await request(app).patch("/settings").set("Authorization", admin.auth).send({ isAcceptingOrders: false });
        await expect(assertPlatformAcceptingOrders()).rejects.toMatchObject({ statusCode: 409, code: "ORDERING_PAUSED" });
    });

    it("refuses an unsupported currency, an unknown time zone and an empty body", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const send = (body: object) => request(app).patch("/settings").set("Authorization", admin.auth).send(body);

        expect((await send({ currency: "BTC" })).status).toBe(422);
        const zone = await send({ timezone: "Mars/Olympus" });
        expect(zone.status).toBe(422);
        expect(zone.body.error.details[0].field).toBe("timezone");
        expect((await send({})).status).toBe(422);
        expect((await send({ timezone: "Europe/London" })).body.settings.timezone).toBe("Europe/London");
    });

    it("is for administrators only", async () => {
        const vendor = await makeAuthedUser({ role: "vendor" });
        expect((await request(app).patch("/settings").send({ currency: "USD" })).status).toBe(401);
        expect((await request(app).patch("/settings").set("Authorization", vendor.auth).send({ currency: "USD" })).status).toBe(403);
    });
});

describe("delivery zones", () => {
    const body = { name: "Zamalek", city: "Cairo", fee: 25, minimumOrder: 100, etaMinutes: 25 };

    it("an administrator creates, edits and lists zones; customers see active ones only", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const created = await request(app).post("/delivery/zones").set("Authorization", admin.auth).send(body);
        expect(created.status).toBe(201);
        expect(created.body.zone).toMatchObject({ ...body, isActive: true });

        await makeZone({ name: "Maadi", city: "Cairo", isActive: false });
        await makeZone({ name: "Smouha", city: "Alexandria" });

        const publicList = await request(app).get("/delivery/zones");
        expect(publicList.body.zones.map((z: { name: string }) => z.name)).toEqual(["Smouha", "Zamalek"]);

        const inCairo = await request(app).get("/delivery/zones?city=cairo");
        expect(inCairo.body.zones.map((z: { name: string }) => z.name)).toEqual(["Zamalek"]);

        const managed = await request(app).get("/delivery/zones/manage").set("Authorization", admin.auth);
        expect(managed.status).toBe(200);
        expect(managed.body.pagination.total).toBe(3);

        const edited = await request(app)
            .patch(`/delivery/zones/${created.body.zone._id}`)
            .set("Authorization", admin.auth)
            .send({ fee: 30 });
        expect(edited.status).toBe(200);
        expect(edited.body.zone.fee).toBe(30);

        const events = await AuditEvent.find({ entity: "zone" }).sort({ at: 1 }).lean();
        expect(events.map((e) => e.action)).toEqual(["zone.create", "zone.update"]);
        expect(events[1].fields).toEqual(["fee"]);
    });

    it("answers 409 ZONE_EXISTS for the same name in the same city", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        await makeZone({ name: "Zamalek", city: "Cairo" });
        const res = await request(app).post("/delivery/zones").set("Authorization", admin.auth).send(body);
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe("ZONE_EXISTS");

        // Same name, other city: fine.
        const other = await request(app).post("/delivery/zones").set("Authorization", admin.auth).send({ ...body, city: "Giza" });
        expect(other.status).toBe(201);
    });

    it("refuses a negative fee and an empty edit", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const zone = await makeZone();
        expect((await request(app).post("/delivery/zones").set("Authorization", admin.auth).send({ ...body, fee: -1 })).status).toBe(422);
        expect((await request(app).patch(`/delivery/zones/${zone._id}`).set("Authorization", admin.auth).send({})).status).toBe(422);
    });

    it("will not delete a zone a branch still serves", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const zone = await makeZone();
        const branch = await makeBranch({ servesZones: [zone._id as Types.ObjectId] });

        const refused = await request(app).delete(`/delivery/zones/${zone._id}`).set("Authorization", admin.auth);
        expect(refused.status).toBe(409);
        expect(refused.body.error.code).toBe("ZONE_IN_USE");

        await branch.deleteOne();
        const ok = await request(app).delete(`/delivery/zones/${zone._id}`).set("Authorization", admin.auth);
        expect(ok.status).toBe(200);
        expect(await DeliveryZone.countDocuments({})).toBe(0);

        const again = await request(app).delete(`/delivery/zones/${zone._id}`).set("Authorization", admin.auth);
        expect(again.status).toBe(404);
        expect(again.body.error.code).toBe("ZONE_NOT_FOUND");
    });

    it("zone management is for administrators only", async () => {
        const vendor = await makeAuthedUser({ role: "vendor" });
        expect((await request(app).post("/delivery/zones").set("Authorization", vendor.auth).send(body)).status).toBe(403);
        expect((await request(app).get("/delivery/zones/manage").set("Authorization", vendor.auth)).status).toBe(403);
    });
});

describe("GET /delivery/quote", () => {
    it("adds the branch's preparation time to the zone's travel time", async () => {
        const zone = await makeZone({ fee: 25, minimumOrder: 100, etaMinutes: 25 });
        const branch = await makeBranch({ servesZones: [zone._id as Types.ObjectId], preparationMinutes: 15 });

        const res = await request(app).get(`/delivery/quote?branchId=${branch._id}&zoneId=${zone._id}`);

        expect(res.status).toBe(200);
        expect(res.body.quote).toEqual({
            served: true,
            zone: { _id: String(zone._id), name: zone.name, nameAr: null, city: "Cairo" },
            fee: 25,
            minimumOrder: 100,
            etaMinutes: 40,
        });
    });

    it("answers served:false for a zone the branch does not serve; an inactive zone is not quoted", async () => {
        const served = await makeZone({ isActive: false });
        const elsewhere = await makeZone();
        const branch = await makeBranch({ servesZones: [served._id as Types.ObjectId] });

        const inactive = await request(app).get(`/delivery/quote?branchId=${branch._id}&zoneId=${served._id}`);
        expect(inactive.status).toBe(404);
        expect(inactive.body.error.code).toBe("ZONE_NOT_FOUND");

        const notServed = await request(app).get(`/delivery/quote?branchId=${branch._id}&zoneId=${elsewhere._id}`);
        expect(notServed.status).toBe(200);
        expect(notServed.body.quote.served).toBe(false);
    });

    it("404s unknown ids and 422s missing ones", async () => {
        const zone = await makeZone();
        const branch = await makeBranch();
        const ghost = new Types.ObjectId();

        expect((await request(app).get(`/delivery/quote?branchId=${ghost}&zoneId=${zone._id}`)).body.error.code).toBe("BRANCH_NOT_FOUND");
        expect((await request(app).get(`/delivery/quote?branchId=${branch._id}&zoneId=${ghost}`)).body.error.code).toBe("ZONE_NOT_FOUND");
        expect((await request(app).get(`/delivery/quote?branchId=${branch._id}`)).status).toBe(422);
    });
});
