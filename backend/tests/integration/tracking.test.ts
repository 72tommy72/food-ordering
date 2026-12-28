import http from "http";
import type { AddressInfo } from "net";
import request from "supertest";
import { Types } from "mongoose";
import { io as connect, Socket } from "socket.io-client";
import app from "../../src/app";
import { attachRealtime, closeRealtime, REALTIME_PATH } from "../../src/modules/Realtime/realtime.server";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import { Branch } from "../../src/modules/Restaurant/restaurant.model";
import { Address } from "../../src/modules/Address/address.model";
import { makeAuthedUser, makeBurger, makeStorefront, pick } from "../helpers/factories";

/** The restaurant offers the delivery, the driver takes it - the two calls one placement is. */
const assignAndAccept = async (vendorAuth: string, orderId: string, driver: { user: { _id: unknown }; auth: string }) => {
    const offered = await request(app).put(`/order/manage/${orderId}/driver`).set("Authorization", vendorAuth).send({ driverId: String(driver.user._id) });
    if (offered.status !== 200) return offered;
    return request(app).post(`/order/driver/${orderId}/accept`).set("Authorization", driver.auth);
};


/**
 * Driver positions: reported over HTTP or the socket, kept only while on
 * shift, shown on tracking screens, and passed live only to those who may see
 * them - the customer not before the order is on its way.
 */

let server: http.Server;
let url: string;
const sockets: Socket[] = [];

beforeAll(async () => {
    server = http.createServer(app);
    attachRealtime(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => {
    while (sockets.length) sockets.pop()!.disconnect();
});
afterAll(async () => {
    await closeRealtime();
    await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function live(token: string): Promise<Socket> {
    const socket = connect(url, { path: REALTIME_PATH, auth: { token }, transports: ["websocket"], reconnection: false, forceNew: true });
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
        socket.once("connect", () => resolve());
        socket.once("connect_error", reject);
    });
    return socket;
}

function collect<T = Record<string, unknown>>(socket: Socket, event: string): T[] {
    const seen: T[] = [];
    socket.on(event, (p: T) => seen.push(p));
    return seen;
}
const settle = () => new Promise((r) => setTimeout(r, 250));

async function onShiftDriver() {
    const d = await makeAuthedUser({ role: "driver" });
    await DriverProfile.create({ userId: d.user._id, isActive: true, onShift: true, vehicle: "motorcycle" });
    return d;
}

const report = (auth: string, body: object) => request(app).put("/driver/me/location").set("Authorization", auth).send(body);

/** A cash delivery, accepted, with a driver on it. */
async function assignedOrder() {
    const store = await makeStorefront();
    await Branch.updateOne({ _id: store.branch._id }, { $set: { "address.location": { lat: 30.0609, lng: 31.2194 } } });
    await Address.updateOne({ _id: store.address._id }, { $set: { location: { lat: 30.0652, lng: 31.2211 } } });
    const burger = await makeBurger(store.branch._id as Types.ObjectId);
    await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), selections: pick(burger, { Size: ["Single"] }) });
    const placed = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });
    const orderId: string = placed.body.order._id;
    await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", store.vendor.auth).send({ status: "processing" });
    const driver = await onShiftDriver();
    await assignAndAccept(store.vendor.auth, orderId, driver);
    return { ...store, driver, orderId };
}

describe("reporting a position", () => {
    it("is stored while on shift, refused off shift, and forgotten on going off shift", async () => {
        const driver = await onShiftDriver();
        const res = await report(driver.auth, { lat: 30.05, lng: 31.23, heading: 90, speed: 8, accuracy: 10 });
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ location: { lat: 30.05, lng: 31.23, heading: 90, stale: false }, sharedWithOrders: 0 });
        expect((await request(app).get("/driver/me").set("Authorization", driver.auth)).body.driver.lastLocation).toMatchObject({ lat: 30.05, lng: 31.23 });

        await request(app).patch("/driver/me").set("Authorization", driver.auth).send({ onShift: false });
        expect((await DriverProfile.findOne({ userId: driver.user._id }).lean())!.location).toBeUndefined();
        const refused = await report(driver.auth, { lat: 30.05, lng: 31.23 });
        expect(refused.status).toBe(409);
        expect(refused.body.error.code).toBe("DRIVER_OFF_SHIFT");
    });

    it("validates coordinates, is for drivers only, and stops for a deactivated driver", async () => {
        const driver = await onShiftDriver();
        expect((await report(driver.auth, { lat: 91, lng: 0 })).status).toBe(422);
        expect((await report(driver.auth, { lat: 0 })).status).toBe(422);
        expect((await report((await makeAuthedUser()).auth, { lat: 0, lng: 0 })).status).toBe(403);

        await report(driver.auth, { lat: 30, lng: 31 });
        const admin = await makeAuthedUser({ role: "admin" });
        await request(app).patch(`/driver/${driver.user._id}/active`).set("Authorization", admin.auth).send({ isActive: false });
        expect((await DriverProfile.findOne({ userId: driver.user._id }).lean())!.location).toBeUndefined();
        expect((await report(driver.auth, { lat: 30, lng: 31 })).body.error.code).toBe("DRIVER_INACTIVE");
    });

    it("shows on the administrators' rota for dispatch", async () => {
        const driver = await onShiftDriver();
        await report(driver.auth, { lat: 30.01, lng: 31.02 });
        const admin = await makeAuthedUser({ role: "admin" });
        const rota = await request(app).get("/driver").set("Authorization", admin.auth);
        expect(rota.body.drivers.find((d: { userId: string }) => d.userId === String(driver.user._id)).lastLocation).toMatchObject({ lat: 30.01, lng: 31.02, stale: false });
    });
});

describe("who sees the driver move", () => {
    it("the restaurant from assignment; the customer only once the order is on its way; strangers never", async () => {
        const { vendor, customer, driver, orderId } = await assignedOrder();
        const [vendorSocket, customerSocket, strangerSocket] = await Promise.all([live(vendor.token), live(customer.token), live((await makeAuthedUser()).token)]);
        const toVendor = collect(vendorSocket, "driver.location");
        const toCustomer = collect(customerSocket, "driver.location");
        const toStranger = collect(strangerSocket, "driver.location");

        expect((await report(driver.auth, { lat: 30.061, lng: 31.2195 })).body.sharedWithOrders).toBe(1);
        await settle();
        expect(toVendor).toEqual([expect.objectContaining({ orderId, driverId: String(driver.user._id), lat: 30.061, lng: 31.2195 })]);
        expect(toCustomer).toEqual([]);

        const beforePickup = await request(app).get(`/order/${orderId}/tracking`).set("Authorization", customer.auth);
        expect(beforePickup.body.tracking).toMatchObject({ orderStatus: "processing", driver: { name: driver.user.userName, vehicle: "motorcycle" }, driverLocation: null });

        await request(app).patch(`/order/driver/${orderId}/status`).set("Authorization", driver.auth).send({ status: "out_for_delivery" });
        await report(driver.auth, { lat: 30.063, lng: 31.2201, heading: 45 });
        await settle();
        expect(toCustomer).toEqual([expect.objectContaining({ orderId, lat: 30.063, heading: 45 })]);
        expect(toStranger).toEqual([]);

        const onTheWay = await request(app).get(`/order/${orderId}/tracking`).set("Authorization", customer.auth);
        expect(onTheWay.body.tracking).toMatchObject({
            orderStatus: "out_for_delivery",
            pickup: { address: { location: { lat: 30.0609, lng: 31.2194 } } },
            dropoff: { location: { lat: 30.0652, lng: 31.2211 } },
            driverLocation: { lat: 30.063, lng: 31.2201, stale: false },
        });
    });

    it("operators see the position on their tracking view; another restaurant and another customer see nothing", async () => {
        const { vendor, driver, orderId } = await assignedOrder();
        await report(driver.auth, { lat: 30.062, lng: 31.22 });
        const managed = await request(app).get(`/order/manage/${orderId}/tracking`).set("Authorization", vendor.auth);
        expect(managed.body.tracking).toMatchObject({ orderStatus: "processing", driverLocation: { lat: 30.062, lng: 31.22 } });

        expect((await request(app).get(`/order/manage/${orderId}/tracking`).set("Authorization", (await makeAuthedUser({ role: "vendor" })).auth)).status).toBe(404);
        expect((await request(app).get(`/order/${orderId}/tracking`).set("Authorization", (await makeAuthedUser()).auth)).status).toBe(404);
    });

    it("after delivery the tracking view no longer names the driver", async () => {
        const { customer, driver, orderId } = await assignedOrder();
        await request(app).patch(`/order/driver/${orderId}/status`).set("Authorization", driver.auth).send({ status: "out_for_delivery" });
        await request(app).patch(`/order/driver/${orderId}/status`).set("Authorization", driver.auth).send({ status: "delivered" });
        const done = await request(app).get(`/order/${orderId}/tracking`).set("Authorization", customer.auth);
        expect(done.body.tracking).toMatchObject({ orderStatus: "delivered", driver: null, driverLocation: null });
    });

    it("a driver's app can report over the socket, at most once a second", async () => {
        const { vendor, driver, orderId } = await assignedOrder();
        const [driverSocket, vendorSocket] = await Promise.all([live(driver.token), live(vendor.token)]);
        const toVendor = collect(vendorSocket, "driver.location");

        const first = await driverSocket.timeout(4000).emitWithAck("driver:location", { lat: 30.07, lng: 31.23 });
        expect(first).toEqual({ ok: true, sharedWithOrders: 1 });
        const tooSoon = await driverSocket.timeout(4000).emitWithAck("driver:location", { lat: 30.071, lng: 31.231 });
        expect(tooSoon).toMatchObject({ ok: false, error: { code: "TOO_FREQUENT" } });
        await new Promise((r) => setTimeout(r, 1050));
        expect(await driverSocket.timeout(4000).emitWithAck("driver:location", { lat: 200, lng: 0 })).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } });

        await settle();
        expect(toVendor).toEqual([expect.objectContaining({ orderId, lat: 30.07 })]);

        const customerSocket = await live((await makeAuthedUser()).token);
        expect(await customerSocket.timeout(2000).emitWithAck("driver:location", { lat: 1, lng: 1 }).catch(() => "no handler")).toBe("no handler");
    });
});
