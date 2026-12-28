import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { User } from "../../src/modules/Auth/auth.model";
import { Order } from "../../src/modules/Order/order.model";
import { LedgerEntry } from "../../src/modules/Finance/finance.model";
import { WalletEntry } from "../../src/modules/Wallet/wallet.model";
import { PlatformSettings } from "../../src/modules/Settings/settings.model";
import { Notification } from "../../src/modules/Notification/notification.model";
import { AuditEvent } from "../../src/modules/Audit/audit.model";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import * as mail from "../../src/utils/sendEmail";
import { makeAuthedUser, makeBurger, makeStorefront, PASSWORD, pick } from "../helpers/factories";
import { deliver as deliverHook, sessionEvent, stripeFake } from "../helpers/stripe-fake";

/** The restaurant offers the delivery, the driver takes it - the two calls one placement is. */
const assignAndAccept = async (vendorAuth: string, orderId: string, driver: { user: { _id: unknown }; auth: string }) => {
    const offered = await request(app).put(`/order/manage/${orderId}/driver`).set("Authorization", vendorAuth).send({ driverId: String(driver.user._id) });
    if (offered.status !== 200) return offered;
    return request(app).post(`/order/driver/${orderId}/accept`).set("Authorization", driver.auth);
};


/**
 * The wallet: credit that pays for orders, loyalty points earned on delivered
 * orders, and invitation rewards. Every movement is an entry; a balance never
 * goes below zero, and a cancelled order gives the wallet part back once.
 */

beforeAll(() => stripeFake.install());
beforeEach(() => stripeFake.reset());

const oid = (v: unknown) => v as Types.ObjectId;
const rules = (set: Record<string, unknown>) => PlatformSettings.updateOne({ key: "platform" }, { $set: set }, { upsert: true });

async function credit(userId: unknown, amount: number, asset: "money" | "points" = "money") {
    const admin = await makeAuthedUser({ role: "admin" });
    return request(app).post(`/wallet/users/${userId}/adjust`).set("Authorization", admin.auth).send({ asset, amount, note: "Goodwill" });
}
const walletOf = async (auth: string) => (await request(app).get("/wallet").set("Authorization", auth)).body.wallet;

/** A storefront with one 100 burger (x qty) in the basket; the zone fee is 25. */
async function basket(qty = 1) {
    const store = await makeStorefront({ fee: 25 });
    const burger = await makeBurger(oid(store.branch._id), { price: 100 });
    await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), quantity: qty, selections: pick(burger, { Size: ["Single"] }) });
    return store;
}
const checkout = (auth: string, body: Record<string, unknown>) => request(app).post("/order/checkout").set("Authorization", auth).send(body);

async function carry(orderId: string, vendorAuth: string) {
    await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", vendorAuth).send({ status: "processing" });
    const driver = await makeAuthedUser({ role: "driver" });
    await DriverProfile.create({ userId: driver.user._id, isActive: true, onShift: true });
    await assignAndAccept(vendorAuth, orderId, driver);
    await request(app).patch(`/order/driver/${orderId}/status`).set("Authorization", driver.auth).send({ status: "out_for_delivery" });
    await request(app).patch(`/order/driver/${orderId}/status`).set("Authorization", driver.auth).send({ status: "delivered" });
    return driver;
}

describe("my wallet", () => {
    it("shows the balance, the points, my invitation code and the rules; an administrator credits and debits it", async () => {
        const me = await makeAuthedUser();
        const first = await walletOf(me.auth);
        expect(first).toMatchObject({ balance: 0, points: 0, pointsWorth: 0, currency: expect.any(String) });
        expect(first.referralCode).toMatch(/^[A-Z0-9]{7}$/);
        expect((await walletOf(me.auth)).referralCode).toBe(first.referralCode);

        expect((await credit(me.user._id, 80)).body.balance).toEqual({ money: 80, points: 0 });
        expect(await Notification.countDocuments({ userId: me.user._id, type: "wallet.credit" })).toBe(1);
        const audit = (await AuditEvent.findOne({ action: "wallet.adjust.money", entityId: String(me.user._id) }).lean())!;
        expect(audit.fields).toEqual(["amount", "note"]);
        expect(JSON.stringify(audit)).not.toContain("Goodwill");

        const tooMuch = await credit(me.user._id, -81);
        expect(tooMuch.status).toBe(409);
        expect(tooMuch.body.error.code).toBe("AMOUNT_EXCEEDS_BALANCE");
        expect((await credit(me.user._id, -30)).body.balance.money).toBe(50);

        const entries = await request(app).get("/wallet/entries?asset=money").set("Authorization", me.auth);
        expect(entries.body.entries.map((e: { amount: number }) => e.amount)).toEqual([-30, 80]);
        const admin = await makeAuthedUser({ role: "admin" });
        expect((await request(app).get(`/wallet/users/${me.user._id}`).set("Authorization", admin.auth)).body.balance).toEqual({ money: 50, points: 0 });
        expect((await request(app).get("/wallet").set("Authorization", admin.auth)).status).toBe(403);
    });
});

describe("paying with the wallet", () => {
    it("cash: the wallet pays first, the driver collects the rest, and a cancellation gives the wallet part back once", async () => {
        const store = await basket(2); // 200 + 25
        await credit(store.customer.user._id, 60);
        const placed = await checkout(store.customer.auth, { addressId: String(store.address._id), paymentMethod: "cash", useWallet: true });
        expect(placed.status).toBe(201);
        expect(placed.body.order).toMatchObject({ totalPrice: 225, walletApplied: 60, amountDue: 165, cashToCollect: 165 });
        expect((await walletOf(store.customer.auth)).balance).toBe(0);

        const cancelled = await request(app).post(`/order/${placed.body.order._id}/cancel`).set("Authorization", store.customer.auth).send({ reason: "Changed my mind" });
        expect(cancelled.status).toBe(200);
        expect((await walletOf(store.customer.auth)).balance).toBe(60);
        expect(await WalletEntry.countDocuments({ orderId: placed.body.order._id })).toBe(2);
    });

    it("the ledger books only the cash due; a wallet that covers everything needs cash and nothing is collected", async () => {
        const store = await basket(1); // 125
        await credit(store.customer.user._id, 500);
        const byCard = await checkout(store.customer.auth, { addressId: String(store.address._id), paymentMethod: "card", useWallet: true });
        expect(byCard.status).toBe(409);
        expect(byCard.body.error.code).toBe("NOTHING_TO_CHARGE");

        const placed = await checkout(store.customer.auth, { addressId: String(store.address._id), paymentMethod: "cash", useWallet: true });
        expect(placed.body.order).toMatchObject({ walletApplied: 125, amountDue: 0, cashToCollect: 0 });
        const orderId: string = placed.body.order._id;
        const driver = await carry(orderId, store.vendor.auth);
        expect((await Order.findById(orderId).lean())!.paymentStatus).toBe("paid");
        expect(await LedgerEntry.countDocuments({ orderId, type: "cash_collected" })).toBe(0);
        expect(await LedgerEntry.countDocuments({ partyId: driver.user._id })).toBe(0);
        expect((await walletOf(store.customer.auth)).balance).toBe(375);
    });

    it("a partial wallet leaves the driver owing only the cash he took", async () => {
        const store = await basket(1);
        await credit(store.customer.user._id, 25);
        const placed = await checkout(store.customer.auth, { addressId: String(store.address._id), paymentMethod: "cash", useWallet: true });
        const driver = await carry(placed.body.order._id, store.vendor.auth);
        const cash = (await LedgerEntry.findOne({ orderId: placed.body.order._id, type: "cash_collected" }).lean())!;
        expect(cash).toMatchObject({ party: "driver", amount: -100 });
        expect(String(cash.partyId)).toBe(String(driver.user._id));
    });

    it("card: Stripe is asked for the rest; the wallet part is taken on settlement, and a cancellation refunds each part to where it came from", async () => {
        const store = await basket(2); // 225
        await credit(store.customer.user._id, 40);
        const started = await checkout(store.customer.auth, { addressId: String(store.address._id), paymentMethod: "card", useWallet: true });
        expect(started.body).toMatchObject({ totalPrice: 225, walletApplied: 40, amountDue: 185 });
        const session = stripeFake.last();
        expect(session.amountTotal).toBe(18500);
        expect((await walletOf(store.customer.auth)).balance).toBe(40); // nothing taken before payment

        expect((await deliverHook(sessionEvent(session))).status).toBe(200);
        expect((await walletOf(store.customer.auth)).balance).toBe(0);
        const orderId: string = started.body.orderId;

        await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", store.vendor.auth).send({ status: "cancelled", reason: "Out of buns" });
        const order = (await Order.findById(orderId).lean())!;
        expect(order.refund).toMatchObject({ status: "succeeded", amount: 185 });
        expect((await walletOf(store.customer.auth)).balance).toBe(40);
    });

    it("card: a wallet spent elsewhere before the payment lands cancels and refunds the card, and takes nothing", async () => {
        const store = await basket(1);
        await credit(store.customer.user._id, 50);
        const started = await checkout(store.customer.auth, { addressId: String(store.address._id), paymentMethod: "card", useWallet: true });
        await credit(store.customer.user._id, -30); // spent meanwhile

        const hook = await deliverHook(sessionEvent(stripeFake.last()));
        expect(hook.status).toBe(200);
        const order = (await Order.findById(started.body.orderId).lean())!;
        expect(order).toMatchObject({ orderStatus: "cancelled", paymentStatus: "refunded" });
        expect(order.refund!.amount).toBe(75);
        expect((await walletOf(store.customer.auth)).balance).toBe(20);
    });

    it("payments racing for the same balance never take it below zero", async () => {
        const a = await basket(1);
        await credit(a.customer.user._id, 100);
        // One basket per customer, so race the payments themselves. A loser
        // is refused (and may retry); nobody is ever charged into the red.
        const { payFromWallet } = await import("../../src/modules/Wallet/wallet.service");
        const results = await Promise.allSettled([1, 2, 3].map(() => payFromWallet({ _id: new Types.ObjectId(), userId: a.customer.user._id, walletApplied: 60 })));
        const won = results.filter((r) => r.status === "fulfilled").length;
        // Colliding spends step back and retry: the balance is used, never overdrawn.
        expect(won).toBe(1);
        expect((await walletOf(a.customer.auth)).balance).toBe(100 - 60 * won);
        for (const r of results) if (r.status === "rejected") expect((r.reason as { code: string }).code).toBe("WALLET_INSUFFICIENT");
        // Sequentially, the balance is spent exactly as far as it goes.
        await payFromWallet({ _id: new Types.ObjectId(), userId: a.customer.user._id, walletApplied: 40 * (1 - won) + 40 });
        expect((await walletOf(a.customer.auth)).balance).toBe(100 - 60 * won - (40 * (1 - won) + 40));
    });
});

describe("loyalty points", () => {
    it("a delivered order earns points on its item sales; points are redeemed into money above the minimum", async () => {
        await rules({ loyaltyEnabled: true, loyaltyPointsPerUnit: 1, loyaltyPointValue: 0.5, loyaltyMinRedeem: 150 });
        const store = await basket(2); // items 200
        const placed = await checkout(store.customer.auth, { addressId: String(store.address._id), paymentMethod: "cash" });
        await carry(placed.body.order._id, store.vendor.auth);
        expect((await walletOf(store.customer.auth)).points).toBe(200);

        const redeem = (points: number) => request(app).post("/wallet/points/redeem").set("Authorization", store.customer.auth).send({ points });
        expect((await redeem(100)).body.error.code).toBe("BELOW_MINIMUM_REDEEM");
        expect((await redeem(500)).body.error.code).toBe("INSUFFICIENT_POINTS");
        const ok = await redeem(160);
        expect(ok.body).toMatchObject({ points: 160, credited: 80, balance: { money: 80, points: 40 } });

        await rules({ loyaltyEnabled: false });
        expect((await redeem(150)).body.error.code).toBe("LOYALTY_DISABLED");
    });
});

describe("invitations", () => {
    let mailSpy: jest.SpyInstance;
    beforeEach(() => (mailSpy = jest.spyOn(mail, "sendEmail")));
    afterEach(() => mailSpy.mockRestore());
    const activationCodeOf = (email: string) =>
        String([...mailSpy.mock.calls].reverse().find((c) => c[0].to === email)?.[0].html ?? "").match(/confirm-email\/([0-9a-f]{64})/)?.[1];

    it("registration takes a friend's code - an unknown one is refused", async () => {
        const friend = await makeAuthedUser();
        const code: string = (await walletOf(friend.auth)).referralCode;
        const body = { userName: "invitee1", email: "invitee1@example.com", password: PASSWORD, confirmPassword: PASSWORD };

        const bad = await request(app).post("/auth/register").send({ ...body, referralCode: "NOPE123" });
        expect(bad.status).toBe(422);
        expect(bad.body.error.code).toBe("INVALID_REFERRAL_CODE");

        expect((await request(app).post("/auth/register").send({ ...body, referralCode: code.toLowerCase() })).status).toBe(201);
        // The invitation applies when the account is activated - by the registration it came with.
        expect((await User.findOne({ email: "invitee1@example.com" }).lean())!.referredBy).toBeUndefined();
        await request(app).get(`/auth/confirm-email/${activationCodeOf("invitee1@example.com")}`);
        expect(String((await User.findOne({ email: "invitee1@example.com" }).lean())!.referredBy)).toBe(String(friend.user._id));
    });

    it("a stranger who registered my email first cannot keep their invitation on my account", async () => {
        const stranger = await makeAuthedUser();
        const friend = await makeAuthedUser();
        const strangersCode: string = (await walletOf(stranger.auth)).referralCode;
        const friendsCode: string = (await walletOf(friend.auth)).referralCode;
        const body = { userName: "realowner", email: "realowner@example.com", password: PASSWORD, confirmPassword: PASSWORD };

        await request(app).post("/auth/register").send({ ...body, userName: "squatter", password: "Squatt3rPass", confirmPassword: "Squatt3rPass", referralCode: strangersCode });
        await request(app).post("/auth/register").send({ ...body, referralCode: friendsCode });
        await request(app).get(`/auth/confirm-email/${activationCodeOf("realowner@example.com")}`);
        const owner = (await User.findOne({ email: "realowner@example.com" }).lean())!;
        expect(String(owner.referredBy)).toBe(String(friend.user._id));
        expect(owner.userName).toBe("realowner");
    });

    it("pays both people once, on the invited customer's first delivered order", async () => {
        await rules({ referralEnabled: true, referrerReward: 50, refereeReward: 30 });
        const friend = await makeAuthedUser();
        const store = await basket(1);
        await User.updateOne({ _id: store.customer.user._id }, { $set: { referredBy: friend.user._id } });

        const first = await checkout(store.customer.auth, { addressId: String(store.address._id), paymentMethod: "cash" });
        await carry(first.body.order._id, store.vendor.auth);
        expect((await walletOf(store.customer.auth)).balance).toBe(30);
        expect((await walletOf(friend.auth)).balance).toBe(50);
        expect(await Notification.countDocuments({ userId: friend.user._id, type: "wallet.referral" })).toBe(1);

        const burger = await makeBurger(oid(store.branch._id), { name: "Second" });
        await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), selections: pick(burger, { Size: ["Single"] }) });
        const second = await checkout(store.customer.auth, { addressId: String(store.address._id), paymentMethod: "cash" });
        await carry(second.body.order._id, store.vendor.auth);
        expect((await walletOf(friend.auth)).balance).toBe(50);
    });
});

describe("deleting an account", () => {
    it("forfeits what is left in the wallet", async () => {
        const me = await makeAuthedUser();
        await credit(me.user._id, 70);
        expect((await request(app).delete("/auth/me").set("Authorization", me.auth).send({ password: PASSWORD })).status).toBe(200);
        const left = await WalletEntry.find({ userId: me.user._id }).lean();
        expect(left.reduce((sum, e) => sum + e.amount, 0)).toBe(0);
        expect(left.map((e) => e.type)).toContain("forfeit");
    });
});
