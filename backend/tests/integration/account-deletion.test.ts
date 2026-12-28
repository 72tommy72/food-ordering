import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import * as mail from "../../src/utils/sendEmail";
import { User } from "../../src/modules/Auth/auth.model";
import { Address } from "../../src/modules/Address/address.model";
import { Order } from "../../src/modules/Order/order.model";
import { AuditEvent } from "../../src/modules/Audit/audit.model";
import { LedgerEntry } from "../../src/modules/Finance/finance.model";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import { makeAuthedUser, makeBurger, makeRestaurant, makeStorefront, pick, PASSWORD } from "../helpers/factories";

/**
 * Deleting an account - in the app, from the web by emailed code, and by an
 * administrator: what is removed, what stays, and what stops it.
 */

let mailSpy: jest.SpyInstance;
beforeEach(() => {
    mailSpy = jest.spyOn(mail, "sendEmail");
});
afterEach(() => mailSpy.mockRestore());

const lastMailTo = (email: string) => [...mailSpy.mock.calls].reverse().find((c) => c[0].to === email)?.[0] as { subject: string; html: string } | undefined;
const codeIn = (html: string) => html.match(/>(\d{6})</)?.[1];

async function customerWithPastOrder() {
    const store = await makeStorefront();
    const burger = await makeBurger(store.branch._id as Types.ObjectId);
    await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), selections: pick(burger, { Size: ["Single"] }) });
    const placed = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash", notes: "Ring twice" });
    return { ...store, orderId: placed.body.order._id as string };
}

describe("deleting my own account", () => {
    it("removes what identifies me, keeps my finished orders anonymised, and I can never sign in again", async () => {
        const { customer, vendor, orderId } = await customerWithPastOrder();
        await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", vendor.auth).send({ status: "cancelled", reason: "Closed" });

        const res = await request(app).delete("/auth/me").set("Authorization", customer.auth).send({ password: PASSWORD });
        expect(res.status).toBe(200);
        expect(res.body.message).toBe("Your account has been deleted");

        expect((await request(app).get("/auth/me").set("Authorization", customer.auth)).status).toBe(401);
        expect((await request(app).post("/auth/login").send({ email: customer.user.email, password: PASSWORD })).status).toBe(401);

        const shell = (await User.findById(customer.user._id).lean())!;
        expect(shell).toMatchObject({ userName: expect.stringMatching(/^deleted_/), email: expect.stringMatching(/@deleted\.invalid$/), isConfirmed: false, deletedAt: expect.any(Date) });
        expect(shell.phone).toBeUndefined();
        expect(await Address.countDocuments({ userId: customer.user._id })).toBe(0);

        const order = (await Order.findById(orderId).lean())!;
        expect(order).toMatchObject({ contactPhone: "Removed", notes: "", deliveryAddress: { line1: "Removed", phone: "Removed", city: "Cairo" } });
        expect(order.deliveryAddress!.floor).toBeUndefined();

        const audit = await AuditEvent.findOne({ action: "user.delete.app", entityId: String(customer.user._id) }).lean();
        expect(audit!.fields).toEqual([]);
        expect((await request(app).get("/auth/users").set("Authorization", (await makeAuthedUser({ role: "admin" })).auth)).body.users.map((u: { _id: string }) => u._id)).not.toContain(String(customer.user._id));
    });

    it("needs the right password, and waits for an order in progress", async () => {
        const { customer } = await customerWithPastOrder();
        const wrong = await request(app).delete("/auth/me").set("Authorization", customer.auth).send({ password: "Wrong1234" });
        expect(wrong.status).toBe(400);
        expect(wrong.body.error.code).toBe("INVALID_CURRENT_PASSWORD");

        const busy = await request(app).delete("/auth/me").set("Authorization", customer.auth).send({ password: PASSWORD });
        expect(busy.status).toBe(409);
        expect(busy.body.error.code).toBe("ACTIVE_ORDERS");
        expect((await User.findById(customer.user._id).lean())!.deletedAt).toBeUndefined();
    });

    it("refuses an administrator, a vendor who owns restaurants, and a driver with cash to settle", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        expect((await request(app).delete("/auth/me").set("Authorization", admin.auth).send({ password: PASSWORD })).status).toBe(403);

        const vendor = await makeAuthedUser({ role: "vendor" });
        await makeRestaurant({ ownerId: vendor.user._id as Types.ObjectId });
        expect((await request(app).delete("/auth/me").set("Authorization", vendor.auth).send({ password: PASSWORD })).body.error.code).toBe("OWNS_RESTAURANTS");

        const driver = await makeAuthedUser({ role: "driver" });
        await DriverProfile.create({ userId: driver.user._id, isActive: true, onShift: true });
        await LedgerEntry.create({ party: "driver", partyId: driver.user._id, type: "cash_collected", amount: -120, currency: "EGP", key: "t:1", at: new Date() });
        expect((await request(app).delete("/auth/me").set("Authorization", driver.auth).send({ password: PASSWORD })).body.error.code).toBe("BALANCE_OUTSTANDING");

        await LedgerEntry.create({ party: "driver", partyId: driver.user._id, type: "collection", amount: 120, currency: "EGP", key: "t:2", at: new Date() });
        expect((await request(app).delete("/auth/me").set("Authorization", driver.auth).send({ password: PASSWORD })).status).toBe(200);
        expect((await DriverProfile.findOne({ userId: driver.user._id }).lean())).toMatchObject({ isActive: false, onShift: false });
    });
});

describe("deleting from the web by emailed code", () => {
    it("emails a code only to a real account, answers the same either way, and the code deletes once", async () => {
        const user = await makeAuthedUser();
        const unknown = await request(app).post("/auth/account-deletion/request").send({ email: "nobody@example.com" });
        const known = await request(app).post("/auth/account-deletion/request").send({ email: user.user.email });
        expect(unknown.body).toEqual(known.body);
        expect(lastMailTo("nobody@example.com")).toBeUndefined();

        const code = codeIn(lastMailTo(user.user.email)!.html)!;
        expect(code).toMatch(/^\d{6}$/);
        const stored = await User.findById(user.user._id).select("+deletionCode").lean();
        expect(stored!.deletionCode).not.toBe(code);

        const wrong = await request(app).post("/auth/account-deletion/confirm").send({ email: user.user.email, code: code === "000000" ? "111111" : "000000" });
        expect(wrong.body.error.code).toBe("INVALID_DELETION_CODE");

        const done = await request(app).post("/auth/account-deletion/confirm").send({ email: user.user.email, code });
        expect(done.status).toBe(200);
        expect((await User.findById(user.user._id).lean())!.deletedAt).toBeInstanceOf(Date);
        expect(await AuditEvent.countDocuments({ action: "user.delete.web" })).toBe(1);
        expect((await request(app).post("/auth/account-deletion/confirm").send({ email: user.user.email, code })).status).toBe(400);
    });

    it("a code dies after five wrong guesses", async () => {
        const user = await makeAuthedUser();
        await request(app).post("/auth/account-deletion/request").send({ email: user.user.email });
        const code = codeIn(lastMailTo(user.user.email)!.html)!;
        const wrong = code === "123456" ? "654321" : "123456";
        for (let i = 0; i < 5; i++) await request(app).post("/auth/account-deletion/confirm").send({ email: user.user.email, code: wrong });
        expect((await request(app).post("/auth/account-deletion/confirm").send({ email: user.user.email, code })).status).toBe(400);
        expect((await User.findById(user.user._id).lean())!.deletedAt).toBeUndefined();
    });
});

describe("administrators", () => {
    it("delete an account, never another administrator's", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const victim = await makeAuthedUser();
        const other = await makeAuthedUser({ role: "admin" });
        expect((await request(app).delete(`/auth/users/${victim.user._id}`).set("Authorization", admin.auth)).status).toBe(200);
        expect((await request(app).delete(`/auth/users/${victim.user._id}`).set("Authorization", admin.auth)).status).toBe(404);
        expect((await request(app).delete(`/auth/users/${other.user._id}`).set("Authorization", admin.auth)).status).toBe(403);
        expect((await request(app).delete(`/auth/users/${other.user._id}`).set("Authorization", victim.auth)).status).toBe(401);
    });
});

describe("emails in the reader's language", () => {
    it("an account registered in Arabic gets its activation and reset emails in Arabic", async () => {
        const email = "arabic.user@example.com";
        await request(app).post("/auth/register").send({ userName: "arabicuser", email, password: "Passw0rdTest", confirmPassword: "Passw0rdTest", language: "ar" });
        const activation = lastMailTo(email)!;
        expect(activation.subject).toBe("تأكيد البريد الإلكتروني");
        expect(activation.html).toContain('dir="rtl"');
        expect(activation.html).toMatch(/confirm-email\/[0-9a-f]{64}/);

        await User.updateOne({ email }, { $set: { isConfirmed: true } });
        await request(app).patch("/auth/forget-password").send({ email });
        expect(lastMailTo(email)!.subject).toBe("كود استرجاع كلمة المرور");

        const english = await makeAuthedUser();
        await request(app).patch("/auth/forget-password").send({ email: english.user.email });
        expect(lastMailTo(english.user.email)!.subject).toBe("Your password reset code");
    });
});
