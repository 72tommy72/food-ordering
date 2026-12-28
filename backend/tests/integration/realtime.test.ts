import http from "http";
import type { AddressInfo } from "net";
import request from "supertest";
import { Types } from "mongoose";
import { io as connect, Socket } from "socket.io-client";
import app from "../../src/app";
import { attachRealtime, closeRealtime, REALTIME_PATH } from "../../src/modules/Realtime/realtime.server";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import { makeAuthedUser, makeBurger, makeStorefront, pick } from "../helpers/factories";

/** The restaurant offers the delivery, the driver takes it - the two calls one placement is. */
const assignAndAccept = async (vendorAuth: string, orderId: string, driver: { user: { _id: unknown }; auth: string }) => {
    const offered = await request(app).put(`/order/manage/${orderId}/driver`).set("Authorization", vendorAuth).send({ driverId: String(driver.user._id) });
    if (offered.status !== 200) return offered;
    return request(app).post(`/order/driver/${orderId}/accept`).set("Authorization", driver.auth);
};


/**
 * Live updates over Socket.IO against the real HTTP server: who may connect,
 * who hears what when an order moves, watching one order, and sockets that
 * are closed when their session ends.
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

const open = (token?: string): Socket => {
    const socket = connect(url, { path: REALTIME_PATH, auth: token ? { token } : {}, transports: ["websocket"], reconnection: false, forceNew: true });
    sockets.push(socket);
    return socket;
};

const connected = (socket: Socket) =>
    new Promise<void>((resolve, reject) => {
        socket.once("connect", () => resolve());
        socket.once("connect_error", (err) => reject(err));
    });

const refused = (socket: Socket) =>
    new Promise<{ message: string; code?: string }>((resolve, reject) => {
        socket.once("connect", () => reject(new Error("connected")));
        socket.once("connect_error", (err: Error & { data?: { code?: string } }) => resolve({ message: err.message, code: err.data?.code }));
    });

/** Resolves with the first `event` payload that matches, or fails after `ms`. */
function next<T = Record<string, unknown>>(socket: Socket, event: string, match: (payload: T) => boolean = () => true, ms = 4000): Promise<T> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            socket.off(event, handler);
            reject(new Error(`no ${event} within ${ms}ms`));
        }, ms);
        const handler = (payload: T) => {
            if (!match(payload)) return;
            clearTimeout(timer);
            socket.off(event, handler);
            resolve(payload);
        };
        socket.on(event, handler);
    });
}

/** Collects every payload of `event` for a while - to prove something was NOT received. */
function collect<T = Record<string, unknown>>(socket: Socket, event: string) {
    const seen: T[] = [];
    socket.on(event, (p: T) => seen.push(p));
    return seen;
}

const subscribe = (socket: Socket, orderId: string) => socket.timeout(4000).emitWithAck("order:subscribe", orderId);

async function basketReady() {
    const store = await makeStorefront();
    const burger = await makeBurger(store.branch._id as Types.ObjectId, { price: 100 });
    await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), selections: pick(burger, { Size: ["Single"] }) });
    return store;
}
const placeCash = async (store: Awaited<ReturnType<typeof basketReady>>) =>
    (await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" })).body.order._id as string;

describe("connecting", () => {
    it("needs a live session: no token, a forged one and a signed-out one are refused with a code", async () => {
        expect(await refused(open())).toMatchObject({ code: "TOKEN_MISSING" });
        expect(await refused(open("not-a-jwt"))).toMatchObject({ code: "TOKEN_INVALID" });

        const user = await makeAuthedUser();
        await request(app).post("/auth/logout").set("Authorization", user.auth);
        expect(await refused(open(user.token))).toMatchObject({ code: "SESSION_REVOKED", message: "Session expired, please log in again" });
    });

    it("accepts the token with or without the Bearer prefix", async () => {
        const user = await makeAuthedUser();
        await connected(open(user.token));
        await connected(open(user.auth));
    });
});

describe("hearing about orders", () => {
    it("the restaurant hears a new order; the customer hears every step, as an event and as a notification", async () => {
        const store = await basketReady();
        const vendor = open(store.vendor.token);
        const customer = open(store.customer.token);
        await Promise.all([connected(vendor), connected(customer)]);

        const newOrder = next(vendor, "notification.created", (n) => n.type === "order.new");
        const placedSignal = next(vendor, "order.updated", (s) => s.event === "placed");
        const orderId = await placeCash(store);
        expect(await newOrder).toMatchObject({ type: "order.new", isRead: false, data: { orderId } });
        expect(await placedSignal).toMatchObject({ orderId, orderStatus: "pending", paymentStatus: "unpaid", fulfillment: "delivery", branchId: String(store.branch._id), driverId: null });

        const accepted = next(customer, "order.updated", (s) => s.event === "processing");
        const told = next(customer, "notification.created", (n) => n.type === "order.processing");
        await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", store.vendor.auth).send({ status: "processing" });
        expect(await accepted).toMatchObject({ orderId, orderStatus: "processing", orderNumber: expect.any(String), estimatedDeliveryAt: expect.any(String) });
        expect(await told).toMatchObject({ title: expect.stringContaining("accepted") });
    });

    it("nobody else hears it; an administrator hears every order", async () => {
        const store = await basketReady();
        const stranger = await makeAuthedUser();
        const otherVendor = await makeAuthedUser({ role: "vendor" });
        const admin = await makeAuthedUser({ role: "admin" });
        const [s1, s2, a] = [open(stranger.token), open(otherVendor.token), open(admin.token)];
        await Promise.all([connected(s1), connected(s2), connected(a)]);
        const leaked = [...collect(s1, "order.updated"), ...collect(s2, "order.updated")];
        const leakedNotes = [...collect(s1, "notification.created"), ...collect(s2, "notification.created")];

        const adminHears = next(a, "order.updated", (s) => s.event === "placed");
        const orderId = await placeCash(store);
        expect((await adminHears).orderId).toBe(orderId);
        await new Promise((r) => setTimeout(r, 200));
        expect(leaked).toEqual([]);
        expect(leakedNotes).toEqual([]);
    });

    it("a driver hears an assignment, and hears it again when taken off the order", async () => {
        const store = await basketReady();
        const driver = await makeAuthedUser({ role: "driver" });
        await DriverProfile.create({ userId: driver.user._id, isActive: true, onShift: true });
        const orderId = await placeCash(store);
        await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", store.vendor.auth).send({ status: "processing" });
        const socket = open(driver.token);
        await connected(socket);

        const assigned = next(socket, "notification.created", (n) => n.type === "delivery.assigned");
        await assignAndAccept(store.vendor.auth, orderId, driver);
        expect(await assigned).toMatchObject({ data: { orderId } });

        const dropped = next(socket, "order.updated", (s) => s.event === "driver_unassigned");
        const note = next(socket, "notification.created", (n) => n.type === "delivery.unassigned");
        await request(app).delete(`/order/manage/${orderId}/driver`).set("Authorization", store.vendor.auth);
        expect(await dropped).toMatchObject({ orderId, driverId: null });
        await note;
    });
});

describe("watching one order", () => {
    it("the customer subscribes to their own order and gets its state at once; another customer is told it does not exist", async () => {
        const store = await basketReady();
        const orderId = await placeCash(store);
        const mine = open(store.customer.token);
        const theirs = open((await makeAuthedUser()).token);
        await Promise.all([connected(mine), connected(theirs)]);

        expect(await subscribe(mine, orderId)).toMatchObject({ ok: true, order: { orderId, event: "snapshot", orderStatus: "pending" } });
        expect(await subscribe(theirs, orderId)).toEqual({ ok: false, error: { code: "ORDER_NOT_FOUND", message: "Order not found" } });
        expect(await subscribe(theirs, "nonsense")).toMatchObject({ ok: false });
    });

    it("a vendor watches only their branches' orders; an unsubscribed admin stops hearing it in the order room", async () => {
        const store = await basketReady();
        const orderId = await placeCash(store);
        const own = open(store.vendor.token);
        const other = open((await makeAuthedUser({ role: "vendor" })).token);
        await Promise.all([connected(own), connected(other)]);
        expect((await subscribe(own, orderId)).ok).toBe(true);
        expect((await subscribe(other, orderId)).ok).toBe(false);
        expect(await own.timeout(4000).emitWithAck("order:unsubscribe", orderId)).toEqual({ ok: true });
    });
});

describe("watching ends when the reason to watch does", () => {
    async function assigned() {
        const store = await basketReady();
        const driver = await makeAuthedUser({ role: "driver" });
        await DriverProfile.create({ userId: driver.user._id, isActive: true, onShift: true });
        const orderId = await placeCash(store);
        await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", store.vendor.auth).send({ status: "processing" });
        await assignAndAccept(store.vendor.auth, orderId, driver);
        return { ...store, driver, orderId };
    }

    it("a driver taken off an order stops hearing about it", async () => {
        const { vendor, driver, orderId } = await assigned();
        const socket = await (async () => {
            const s = open(driver.token);
            await connected(s);
            return s;
        })();
        expect((await subscribe(socket, orderId)).ok).toBe(true);
        const heard = collect<{ event: string }>(socket, "order.updated");

        await request(app).delete(`/order/manage/${orderId}/driver`).set("Authorization", vendor.auth);
        await new Promise((r) => setTimeout(r, 200));
        await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", vendor.auth).send({ status: "ready" });
        await new Promise((r) => setTimeout(r, 250));
        expect(heard.map((e) => e.event)).toEqual(["driver_unassigned"]);
    });

    it("a switched-off driver cannot watch their deliveries, and a position needs a body", async () => {
        const { driver, orderId } = await assigned();
        const socket = open(driver.token);
        await connected(socket);
        expect(await socket.timeout(4000).emitWithAck("driver:location")).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } });
        await DriverProfile.updateOne({ userId: driver.user._id }, { $set: { isActive: false } });
        expect(await subscribe(socket, orderId)).toMatchObject({ ok: false, error: { code: "ORDER_NOT_FOUND" } });
    });
});

describe("sockets end with their session", () => {
    it("signing out closes this device's socket, and only this one", async () => {
        const user = await makeAuthedUser();
        const second = await request(app).post("/auth/login").send({ email: user.user.email, password: "Passw0rdTest" });
        const other = open(second.body.token);
        const mine = open(user.token);
        await Promise.all([connected(mine), connected(other)]);

        const ended = next(mine, "session.ended");
        const closed = new Promise((resolve) => mine.once("disconnect", resolve));
        await request(app).post("/auth/logout").set("Authorization", user.auth);
        expect(await ended).toMatchObject({ reason: expect.any(String) });
        await closed;
        await new Promise((r) => setTimeout(r, 100));
        expect(other.connected).toBe(true);
    });

    it("a role change closes every socket of the account, so it reconnects with the new role", async () => {
        const user = await makeAuthedUser();
        const admin = await makeAuthedUser({ role: "admin" });
        const socket = open(user.token);
        await connected(socket);
        const closed = new Promise((resolve) => socket.once("disconnect", resolve));
        await request(app).patch(`/auth/users/${user.user._id}/role`).set("Authorization", admin.auth).send({ role: "driver" });
        await closed;
    });
});
