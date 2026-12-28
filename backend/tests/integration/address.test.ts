import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Address } from "../../src/modules/Address/address.model";
import { MAX_ADDRESSES } from "../../src/modules/Address/address.types";
import { resolveDeliveryAddress } from "../../src/modules/Address/address.service";
import { DeliveryZone } from "../../src/modules/Delivery/delivery.model";
import { makeAuthedUser, makeZone } from "../helpers/factories";

/**
 * The customer's address book: zone-bound addresses, one default, a size
 * limit, and ownership that answers 404 across accounts.
 */

const body = (zoneId: unknown, extra: object = {}) => ({
    label: "home",
    line1: "12 Brazil Street",
    city: "Cairo",
    zoneId: String(zoneId),
    ...extra,
});

describe("POST /addresses", () => {
    it("saves an address with its zone; the first one becomes the default", async () => {
        const { auth } = await makeAuthedUser();
        const zone = await makeZone({ name: "Zamalek" });

        const res = await request(app)
            .post("/addresses")
            .set("Authorization", auth)
            .send(body(zone._id, { floor: "4", notes: "Ring twice", location: { lat: 30.06, lng: 31.22 }, title: "" }));

        expect(res.status).toBe(201);
        expect(res.body.address).toMatchObject({
            label: "home",
            floor: "4",
            notes: "Ring twice",
            location: { lat: 30.06, lng: 31.22 },
            isDefault: true,
            isDeliverable: true,
            zone: { _id: String(zone._id), name: "Zamalek", city: "Cairo", isActive: true },
        });
        expect(res.body.address).not.toHaveProperty("title");
        expect(res.body.address).not.toHaveProperty("userId");
    });

    it("a later address is not the default unless asked; asking moves the default", async () => {
        const { auth } = await makeAuthedUser();
        const zone = await makeZone();
        const first = await request(app).post("/addresses").set("Authorization", auth).send(body(zone._id));
        const second = await request(app).post("/addresses").set("Authorization", auth).send(body(zone._id, { label: "work" }));
        expect(second.body.address.isDefault).toBe(false);

        const third = await request(app).post("/addresses").set("Authorization", auth).send(body(zone._id, { isDefault: true }));
        expect(third.body.address.isDefault).toBe(true);

        const list = await request(app).get("/addresses").set("Authorization", auth);
        expect(list.body.addresses.map((a: { _id: string; isDefault: boolean }) => [a._id, a.isDefault])).toEqual([
            [third.body.address._id, true],
            [second.body.address._id, false],
            [first.body.address._id, false],
        ]);
    });

    it("refuses an unknown or inactive zone with 422 ZONE_NOT_AVAILABLE", async () => {
        const { auth } = await makeAuthedUser();
        const inactive = await makeZone({ isActive: false });

        const ghost = await request(app).post("/addresses").set("Authorization", auth).send(body(new Types.ObjectId()));
        expect(ghost.status).toBe(422);
        expect(ghost.body.error.code).toBe("ZONE_NOT_AVAILABLE");

        const off = await request(app).post("/addresses").set("Authorization", auth).send(body(inactive._id));
        expect(off.body.error.code).toBe("ZONE_NOT_AVAILABLE");

        expect((await request(app).post("/addresses").set("Authorization", auth).send({ line1: "x" })).status).toBe(422);
    });

    it(`stops at ${MAX_ADDRESSES} addresses with 409 ADDRESS_LIMIT_REACHED`, async () => {
        const { auth, user } = await makeAuthedUser();
        const zone = await makeZone();
        await Address.insertMany(
            Array.from({ length: MAX_ADDRESSES }, (_, i) => ({ userId: user._id, label: "other", line1: `Street ${i}`, city: "Cairo", zoneId: zone._id }))
        );
        const res = await request(app).post("/addresses").set("Authorization", auth).send(body(zone._id));
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe("ADDRESS_LIMIT_REACHED");
    });

    it("is for customers only", async () => {
        const vendor = await makeAuthedUser({ role: "vendor" });
        const zone = await makeZone();
        expect((await request(app).get("/addresses")).status).toBe(401);
        expect((await request(app).post("/addresses").set("Authorization", vendor.auth).send(body(zone._id))).status).toBe(403);
    });
});

describe("editing, defaults and deletion", () => {
    it("edits fields and clears an optional one with an empty string", async () => {
        const { auth } = await makeAuthedUser();
        const zone = await makeZone();
        const created = await request(app).post("/addresses").set("Authorization", auth).send(body(zone._id, { notes: "Old note", floor: "2" }));

        const res = await request(app)
            .patch(`/addresses/${created.body.address._id}`)
            .set("Authorization", auth)
            .send({ notes: "", floor: "5", label: "work" });

        expect(res.status).toBe(200);
        expect(res.body.address).toMatchObject({ floor: "5", label: "work" });
        expect(res.body.address).not.toHaveProperty("notes");
    });

    it("refuses isDefault:false and an empty edit", async () => {
        const { auth } = await makeAuthedUser();
        const zone = await makeZone();
        const created = await request(app).post("/addresses").set("Authorization", auth).send(body(zone._id));
        const id = created.body.address._id;
        expect((await request(app).patch(`/addresses/${id}`).set("Authorization", auth).send({ isDefault: false })).status).toBe(422);
        expect((await request(app).patch(`/addresses/${id}`).set("Authorization", auth).send({})).status).toBe(422);
    });

    it("keeps an address whose zone was deactivated, but reports it undeliverable", async () => {
        const { auth } = await makeAuthedUser();
        const zone = await makeZone();
        const created = await request(app).post("/addresses").set("Authorization", auth).send(body(zone._id));
        await DeliveryZone.updateOne({ _id: zone._id }, { $set: { isActive: false } });

        const res = await request(app).get(`/addresses/${created.body.address._id}`).set("Authorization", auth);
        expect(res.body.address).toMatchObject({ isDeliverable: false, zone: { isActive: false } });

        // Editing other fields still works; moving INTO an inactive zone does not.
        const other = await makeZone({ isActive: false });
        expect((await request(app).patch(`/addresses/${created.body.address._id}`).set("Authorization", auth).send({ notes: "x" })).status).toBe(200);
        expect((await request(app).patch(`/addresses/${created.body.address._id}`).set("Authorization", auth).send({ zoneId: String(other._id) })).status).toBe(422);
    });

    it("PUT /:id/default moves the default", async () => {
        const { auth } = await makeAuthedUser();
        const zone = await makeZone();
        const a = await request(app).post("/addresses").set("Authorization", auth).send(body(zone._id));
        const b = await request(app).post("/addresses").set("Authorization", auth).send(body(zone._id));

        const res = await request(app).put(`/addresses/${b.body.address._id}/default`).set("Authorization", auth);
        expect(res.status).toBe(200);
        expect(res.body.address.isDefault).toBe(true);
        expect((await Address.findById(a.body.address._id))?.isDefault).toBe(false);
    });

    it("deleting the default promotes the newest remaining address", async () => {
        const { auth, user } = await makeAuthedUser();
        const zone = await makeZone();
        const a = await request(app).post("/addresses").set("Authorization", auth).send(body(zone._id));
        await request(app).post("/addresses").set("Authorization", auth).send(body(zone._id));
        const c = await request(app).post("/addresses").set("Authorization", auth).send(body(zone._id));

        expect((await request(app).delete(`/addresses/${a.body.address._id}`).set("Authorization", auth)).status).toBe(200);
        const defaults = await Address.find({ userId: user._id, isDefault: true }).lean();
        expect(defaults.map((d) => String(d._id))).toEqual([c.body.address._id]);
    });
});

describe("ownership", () => {
    it("another customer's address is 404 on every route", async () => {
        const owner = await makeAuthedUser();
        const other = await makeAuthedUser();
        const zone = await makeZone();
        const created = await request(app).post("/addresses").set("Authorization", owner.auth).send(body(zone._id));
        const id = created.body.address._id;

        expect((await request(app).get(`/addresses/${id}`).set("Authorization", other.auth)).status).toBe(404);
        expect((await request(app).patch(`/addresses/${id}`).set("Authorization", other.auth).send({ notes: "mine now" })).status).toBe(404);
        expect((await request(app).put(`/addresses/${id}/default`).set("Authorization", other.auth)).status).toBe(404);
        const del = await request(app).delete(`/addresses/${id}`).set("Authorization", other.auth);
        expect(del.status).toBe(404);
        expect(del.body.error.code).toBe("ADDRESS_NOT_FOUND");

        expect((await request(app).get("/addresses").set("Authorization", other.auth)).body.addresses).toEqual([]);
        expect(await Address.countDocuments({})).toBe(1);
    });
});

describe("resolveDeliveryAddress (what checkout will call)", () => {
    it("answers the address and its zone, or refuses an inactive zone with 409", async () => {
        const { auth, user } = await makeAuthedUser();
        const zone = await makeZone();
        const created = await request(app).post("/addresses").set("Authorization", auth).send(body(zone._id));

        const ok = await resolveDeliveryAddress(String(user._id), created.body.address._id);
        expect(String(ok.zone._id)).toBe(String(zone._id));

        await DeliveryZone.updateOne({ _id: zone._id }, { $set: { isActive: false } });
        await expect(resolveDeliveryAddress(String(user._id), created.body.address._id)).rejects.toMatchObject({
            statusCode: 409,
            code: "ZONE_NOT_AVAILABLE",
        });
        await expect(resolveDeliveryAddress(String(new Types.ObjectId()), created.body.address._id)).rejects.toMatchObject({
            statusCode: 404,
        });
    });
});
