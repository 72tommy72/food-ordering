import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { DeliveryZone } from "../../src/modules/Delivery/delivery.model";
import { pointInPolygon } from "../../src/common/geo";
import { makeAuthedUser, makeBurger, makeStorefront, pick } from "../helpers/factories";

/** Delivery zones drawn on the map: finding a zone from a pin, and keeping pins inside their zone. */

const square = (lat: number, lng: number, d: number) => [
    { lat: lat + d, lng: lng - d },
    { lat: lat + d, lng: lng + d },
    { lat: lat - d, lng: lng + d },
    { lat: lat - d, lng: lng - d },
];

describe("point in polygon", () => {
    it("counts inside, outside and the edge", () => {
        const sq = square(30, 31, 0.01);
        expect(pointInPolygon({ lat: 30, lng: 31 }, sq)).toBe(true);
        expect(pointInPolygon({ lat: 30.02, lng: 31 }, sq)).toBe(false);
        expect(pointInPolygon({ lat: 30.01, lng: 31 }, sq)).toBe(true);
    });
});

describe("zones drawn on the map", () => {
    it("an administrator draws a zone; a pin finds it, the smallest overlapping zone wins", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const big = await request(app).post("/delivery/zones").set("Authorization", admin.auth).send({ name: "Downtown", city: "Cairo", fee: 30, boundary: square(30.05, 31.24, 0.05) });
        expect(big.status).toBe(201);
        expect(big.body.zone.boundary).toHaveLength(4);
        const small = await request(app).post("/delivery/zones").set("Authorization", admin.auth).send({ name: "Garden City", city: "Cairo", fee: 20, boundary: square(30.04, 31.23, 0.005) });

        const inSmall = await request(app).get("/delivery/zones/locate?lat=30.041&lng=31.231");
        expect(inSmall.body.zone._id).toBe(small.body.zone._id);
        const inBig = await request(app).get("/delivery/zones/locate?lat=30.08&lng=31.27");
        expect(inBig.body.zone._id).toBe(big.body.zone._id);
        expect((await request(app).get("/delivery/zones/locate?lat=29.5&lng=31.0")).body.zone).toBeNull();

        const line = await request(app).post("/delivery/zones").set("Authorization", admin.auth).send({ name: "Line", city: "Cairo", fee: 1, boundary: [{ lat: 1, lng: 1 }, { lat: 2, lng: 2 }, { lat: 3, lng: 3 }] });
        expect(line.status).toBe(422);
        const cleared = await request(app).patch(`/delivery/zones/${small.body.zone._id}`).set("Authorization", admin.auth).send({ boundary: null });
        expect(cleared.body.zone.boundary).toBeNull();
    });

    it("an address can be saved with only a pin, a pin outside its zone is refused, and moving the pin follows the zone", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const zamalek = await request(app).post("/delivery/zones").set("Authorization", admin.auth).send({ name: "Zamalek X", city: "Cairo", fee: 25, boundary: square(30.06, 31.22, 0.01) });
        const dokki = await request(app).post("/delivery/zones").set("Authorization", admin.auth).send({ name: "Dokki X", city: "Cairo", fee: 25, boundary: square(30.04, 31.2, 0.01) });
        const me = await makeAuthedUser();
        const save = (body: Record<string, unknown>) => request(app).post("/addresses").set("Authorization", me.auth).send({ line1: "12 Brazil Street", city: "Cairo", ...body });

        const byPin = await save({ location: { lat: 30.061, lng: 31.221 } });
        expect(byPin.status).toBe(201);
        expect(byPin.body.address.zoneId).toBe(zamalek.body.zone._id);

        const outside = await save({ zoneId: zamalek.body.zone._id, location: { lat: 30.04, lng: 31.2 } });
        expect(outside.status).toBe(422);
        expect(outside.body.error.code).toBe("OUTSIDE_ZONE");
        expect((await save({ location: { lat: 10, lng: 10 } })).body.error.code).toBe("ZONE_NOT_AVAILABLE");
        expect((await save({})).status).toBe(422);

        const moved = await request(app).patch(`/addresses/${byPin.body.address._id}`).set("Authorization", me.auth).send({ location: { lat: 30.041, lng: 31.201 } });
        expect(moved.body.address.zoneId).toBe(dokki.body.zone._id);
    });

    it("checkout refuses a saved address whose zone was redrawn around it, and takes a typed address by pin", async () => {
        const store = await makeStorefront();
        await DeliveryZone.updateOne({ _id: store.zone._id }, { $set: { boundary: square(30.06, 31.22, 0.01) } });
        await request(app).patch(`/addresses/${store.address._id}`).set("Authorization", store.customer.auth).send({ location: { lat: 30.061, lng: 31.221 } });
        const burger = await makeBurger(store.branch._id as Types.ObjectId);
        await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), selections: pick(burger, { Size: ["Single"] }) });

        // Redrawn elsewhere: the saved pin is now outside.
        await DeliveryZone.updateOne({ _id: store.zone._id }, { $set: { boundary: square(30.2, 31.4, 0.01) } });
        const list = await request(app).get("/addresses").set("Authorization", store.customer.auth);
        expect(list.body.addresses[0].isDeliverable).toBe(false);
        const refused = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });
        expect(refused.body.error.code).toBe("OUTSIDE_ZONE");

        const typed = await request(app)
            .post("/order/checkout")
            .set("Authorization", store.customer.auth)
            .send({ address: { line1: "5 Nile Corniche", city: "Cairo", location: { lat: 30.2, lng: 31.4 }, phone: "+201000000000" }, paymentMethod: "cash" });
        expect(typed.status).toBe(201);
        expect(typed.body.order.deliveryAddress.zoneId).toBe(String(store.zone._id));
    });
});
