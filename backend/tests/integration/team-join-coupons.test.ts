import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { User } from "../../src/modules/Auth/auth.model";
import { Restaurant } from "../../src/modules/Restaurant/restaurant.model";
import { RestaurantInvitation, RestaurantMember } from "../../src/modules/Team/team.model";
import { JoinRequest } from "../../src/modules/JoinRequest/join-request.model";
import { Notification } from "../../src/modules/Notification/notification.model";
import { Coupon } from "../../src/modules/Coupon/coupon.model";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import * as mail from "../../src/utils/sendEmail";
import { makeAuthedUser, makeBurger, makeRestaurant, makeStorefront, makeVendorBranch, pick } from "../helpers/factories";

/** A restaurant's team (owner + staff by invitation), requests to join the platform, and owners' own coupons. */

let mailSpy: jest.SpyInstance;
beforeEach(() => (mailSpy = jest.spyOn(mail, "sendEmail")));
afterEach(() => mailSpy.mockRestore());
const lastMailTo = (to: string) => [...mailSpy.mock.calls].reverse().find((c) => c[0].to === to)?.[0] as { subject: string; html: string } | undefined;
const tokenIn = (html?: string) => decodeURIComponent(html?.match(/team\/join\?token=([^"&]+)/)?.[1] ?? "");
const oid = (v: unknown) => v as Types.ObjectId;

/** An owner's storefront, plus a vendor invited to its staff who has accepted. */
async function withStaff() {
    const store = await makeStorefront();
    const staff = await makeAuthedUser({ role: "vendor", email: `staff${Date.now()}${Math.floor(Math.random() * 1e4)}@example.com` });
    const invited = await request(app).post(`/team/restaurants/${store.restaurant._id}/invitations`).set("Authorization", store.vendor.auth).send({ email: staff.user.email.toUpperCase() });
    expect(invited.status).toBe(201);
    const token = tokenIn(lastMailTo(staff.user.email)?.html);
    const accepted = await request(app).post("/team/invitations/accept").set("Authorization", staff.auth).send({ token });
    expect(accepted.status).toBe(200);
    return { ...store, staff, token };
}

describe("inviting staff", () => {
    it("emails a one-time link; the invited vendor joins and the team lists them", async () => {
        const store = await makeStorefront();
        const staff = await makeAuthedUser({ role: "vendor", email: "kareem.staff@example.com" });
        const invited = await request(app).post(`/team/restaurants/${store.restaurant._id}/invitations`).set("Authorization", store.vendor.auth).send({ email: "Kareem.Staff@example.com" });
        expect(invited.status).toBe(201);
        expect(invited.body.invitation).toMatchObject({ email: "kareem.staff@example.com", kind: "staff", expired: false });
        const token = tokenIn(lastMailTo("kareem.staff@example.com")?.html);
        expect(token.length).toBeGreaterThanOrEqual(20);
        // Only the digest is stored.
        expect(JSON.stringify(await RestaurantInvitation.find().lean())).not.toContain(token);

        const preview = await request(app).get(`/team/invitations/preview?token=${encodeURIComponent(token)}`);
        expect(preview.status).toBe(200);
        expect(preview.body.invitation).toMatchObject({ kind: "staff", expired: false, restaurant: { _id: String(store.restaurant._id) } });
        expect(preview.body.invitation.email).toMatch(/^k\*+@example\.com$/);

        // Somebody else signed in cannot use it.
        const other = await makeAuthedUser({ role: "vendor" });
        const wrong = await request(app).post("/team/invitations/accept").set("Authorization", other.auth).send({ token });
        expect([wrong.status, wrong.body.error.code]).toEqual([403, "INVITATION_EMAIL_MISMATCH"]);

        const ok = await request(app).post("/team/invitations/accept").set("Authorization", staff.auth).send({ token });
        expect(ok.status).toBe(200);
        expect(ok.body).toMatchObject({ access: "staff", restaurant: { _id: String(store.restaurant._id), access: "staff" } });
        expect(ok.body.restaurant.commissionRate).toBeUndefined();
        // Used once.
        expect((await request(app).post("/team/invitations/accept").set("Authorization", staff.auth).send({ token })).body.error.code).toBe("INVITATION_NOT_FOUND");
        expect(await Notification.countDocuments({ userId: store.vendor.user._id, type: "team.joined" })).toBe(1);

        const team = await request(app).get(`/team/restaurants/${store.restaurant._id}`).set("Authorization", store.vendor.auth);
        expect(team.status).toBe(200);
        expect(team.body.team.owner._id).toBe(String(store.vendor.user._id));
        expect(team.body.team.staff.map((s: { _id: string }) => s._id)).toEqual([String(staff.user._id)]);
        expect(team.body.team.invitations).toEqual([]);

        // Already on it; the owner cannot be invited; administrators and drivers cannot join.
        const again = await request(app).post(`/team/restaurants/${store.restaurant._id}/invitations`).set("Authorization", store.vendor.auth).send({ email: "kareem.staff@example.com" });
        expect(again.body.error.code).toBe("ALREADY_STAFF");
        const self = await request(app).post(`/team/restaurants/${store.restaurant._id}/invitations`).set("Authorization", store.vendor.auth).send({ email: store.vendor.user.email });
        expect(self.body.error.code).toBe("ALREADY_OWNER");
        const driver = await makeAuthedUser({ role: "driver" });
        const asDriver = await request(app).post(`/team/restaurants/${store.restaurant._id}/invitations`).set("Authorization", store.vendor.auth).send({ email: driver.user.email });
        expect(asDriver.body.error.code).toBe("ROLE_CONFLICT");
    });

    it("turns a customer account into a restaurant account only when asked to, and not with an order in progress", async () => {
        const store = await makeStorefront();
        const burger = await makeBurger(oid(store.branch._id));
        const customer = await makeAuthedUser({ email: "soon.staff@example.com" });
        await request(app).post(`/team/restaurants/${store.restaurant._id}/invitations`).set("Authorization", store.vendor.auth).send({ email: "soon.staff@example.com" });
        const token = tokenIn(lastMailTo("soon.staff@example.com")?.html);

        const unconfirmed = await request(app).post("/team/invitations/accept").set("Authorization", customer.auth).send({ token });
        expect([unconfirmed.status, unconfirmed.body.error.code]).toEqual([409, "ACCOUNT_SWITCH_REQUIRED"]);
        expect((await User.findById(customer.user._id).lean())!.role).toBe("customer");

        // The storefront's own customer has an order in progress - their invitation waits until it is finished.
        await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), quantity: 1, selections: pick(burger, { Size: ["Single"] }) });
        const order = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });
        expect(order.status).toBe(201);
        await request(app).post(`/team/restaurants/${store.restaurant._id}/invitations`).set("Authorization", store.vendor.auth).send({ email: store.customer.user.email });
        const busyToken = tokenIn(lastMailTo(store.customer.user.email)?.html);
        const busy = await request(app).post("/team/invitations/accept").set("Authorization", store.customer.auth).send({ token: busyToken, switchAccount: true });
        expect(busy.body.error.code).toBe("ACTIVE_ORDERS");

        const ok = await request(app).post("/team/invitations/accept").set("Authorization", customer.auth).send({ token, switchAccount: true });
        expect(ok.status).toBe(200);
        expect(ok.body.user.role).toBe("vendor");
        // A restaurant account cannot order.
        expect((await request(app).get("/cart").set("Authorization", customer.auth)).status).toBe(403);
    });

    it("withdraws, expires, and caps invitations; staff cannot manage the team", async () => {
        const { restaurant, vendor, staff } = await withStaff();
        const invite = (auth: string, email: string) => request(app).post(`/team/restaurants/${restaurant._id}/invitations`).set("Authorization", auth).send({ email });

        expect((await invite(staff.auth, "x@example.com")).body.error.code).toBe("OWNER_ONLY");
        expect((await request(app).get(`/team/restaurants/${restaurant._id}`).set("Authorization", staff.auth)).body.error.code).toBe("OWNER_ONLY");
        const stranger = await makeAuthedUser({ role: "vendor" });
        expect((await request(app).get(`/team/restaurants/${restaurant._id}`).set("Authorization", stranger.auth)).status).toBe(404);

        const sent = await invite(vendor.auth, "later@example.com");
        const token = tokenIn(lastMailTo("later@example.com")?.html);
        const withdrawn = await request(app).delete(`/team/restaurants/${restaurant._id}/invitations/${sent.body.invitation._id}`).set("Authorization", vendor.auth);
        expect(withdrawn.status).toBe(200);
        expect((await request(app).get(`/team/invitations/preview?token=${token}`)).status).toBe(404);

        await invite(vendor.auth, "expired@example.com");
        const expiredToken = tokenIn(lastMailTo("expired@example.com")?.html);
        await RestaurantInvitation.updateOne({ email: "expired@example.com" }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
        expect((await request(app).get(`/team/invitations/preview?token=${expiredToken}`)).body.invitation.expired).toBe(true);
        const late = await makeAuthedUser({ role: "vendor", email: "expired@example.com" });
        expect((await request(app).post("/team/invitations/accept").set("Authorization", late.auth).send({ token: expiredToken })).body.error.code).toBe("INVITATION_EXPIRED");

        // 1 staff + 19 open invitations = 20: the next one is refused.
        for (let i = 0; i < 19; i += 1) expect((await invite(vendor.auth, `crowd${i}@example.com`)).status).toBe(201);
        expect((await invite(vendor.auth, "one.too.many@example.com")).body.error.code).toBe("TEAM_FULL");
    });

    it("withdraws the invitation when its email cannot be sent", async () => {
        const store = await makeStorefront();
        mailSpy.mockResolvedValueOnce(false);
        const res = await request(app).post(`/team/restaurants/${store.restaurant._id}/invitations`).set("Authorization", store.vendor.auth).send({ email: "unreachable@example.com" });
        expect([res.status, res.body.error.code]).toEqual([502, "EMAIL_SEND_FAILED"]);
        expect(await RestaurantInvitation.countDocuments({ email: "unreachable@example.com" })).toBe(0);
    });
});

describe("what staff can and cannot do", () => {
    it("run orders, menu sections and branch hours, and hear about new orders", async () => {
        const store = await withStaff();
        const { staff, restaurant, branch } = store;

        const list = await request(app).get("/restaurants/manage").set("Authorization", staff.auth);
        expect(list.body.restaurants).toHaveLength(1);
        expect(list.body.restaurants[0]).toMatchObject({ _id: String(restaurant._id), access: "staff" });
        expect(list.body.restaurants[0].commissionRate).toBeUndefined();
        const own = await request(app).get("/restaurants/manage").set("Authorization", store.vendor.auth);
        expect(own.body.restaurants[0]).toMatchObject({ access: "owner", commissionRate: null });

        const burger = await makeBurger(oid(branch._id));
        await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), quantity: 1, selections: pick(burger, { Size: ["Single"] }) });
        const placed = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });
        expect(placed.status).toBe(201);
        expect(await Notification.countDocuments({ userId: staff.user._id, type: "order.new" })).toBe(1);
        expect(await Notification.countDocuments({ userId: store.vendor.user._id, type: "order.new" })).toBe(1);

        const queue = await request(app).get("/order/manage").set("Authorization", staff.auth);
        expect(queue.body.orders.map((o: { _id: string }) => o._id)).toEqual([placed.body.order._id]);
        const accepted = await request(app).patch(`/order/manage/${placed.body.order._id}/status`).set("Authorization", staff.auth).send({ status: "processing" });
        expect(accepted.status).toBe(200);

        expect((await request(app).post(`/restaurants/${restaurant._id}/sections`).set("Authorization", staff.auth).send({ name: "Offers" })).status).toBe(201);
        const hours = await request(app).put(`/restaurants/branches/${branch._id}/hours`).set("Authorization", staff.auth).send({ openingHours: [{ day: 1, open: "10:00", close: "23:00" }] });
        expect(hours.status).toBe(200);
        expect((await request(app).patch(`/restaurants/branches/${branch._id}`).set("Authorization", staff.auth).send({ isAcceptingOrders: false })).status).toBe(200);
    });

    it("are told money, the profile, branches and coupons are the owner's", async () => {
        const { staff, restaurant, branch } = await withStaff();
        const code = (res: request.Response) => [res.status, res.body.error?.code];

        expect(code(await request(app).patch(`/restaurants/${restaurant._id}`).set("Authorization", staff.auth).field("description", "mine now"))).toEqual([403, "OWNER_ONLY"]);
        expect(code(await request(app).post(`/restaurants/${restaurant._id}/branches`).set("Authorization", staff.auth).send({ name: "New", phone: "+20 2 0000 0000", address: { line1: "1 Street", city: "Cairo" } }))).toEqual([403, "OWNER_ONLY"]);
        expect(code(await request(app).delete(`/restaurants/branches/${branch._id}`).set("Authorization", staff.auth))).toEqual([403, "OWNER_ONLY"]);
        expect(code(await request(app).get(`/finance/restaurants/${restaurant._id}`).set("Authorization", staff.auth))).toEqual([403, "OWNER_ONLY"]);
        expect(code(await request(app).get("/reports/dashboard").set("Authorization", staff.auth))).toEqual([403, "OWNER_ONLY"]);
        expect(code(await request(app).get(`/reports/sales?branchId=${branch._id}`).set("Authorization", staff.auth))).toEqual([403, "OWNER_ONLY"]);
        expect((await request(app).get("/finance/restaurants").set("Authorization", staff.auth)).body.restaurants).toEqual([]);

        const coupon = await request(app).post("/coupon").set("Authorization", staff.auth).send({ code: "STAFF10", discountType: "fixed", discountValue: 10, expiresAt: new Date(Date.now() + 86_400_000), restaurantId: String(restaurant._id) });
        expect([coupon.status, coupon.body.error.details[0].field]).toEqual([422, "restaurantId"]);
    });

    it("lose access when removed, and can leave on their own", async () => {
        const store = await withStaff();
        const removed = await request(app).delete(`/team/restaurants/${store.restaurant._id}/members/${store.staff.user._id}`).set("Authorization", store.vendor.auth);
        expect(removed.status).toBe(200);
        expect((await request(app).get(`/restaurants/manage/${store.restaurant._id}`).set("Authorization", store.staff.auth)).status).toBe(404);
        expect(await Notification.countDocuments({ userId: store.staff.user._id, type: "team.removed" })).toBe(1);
        expect((await request(app).delete(`/team/restaurants/${store.restaurant._id}/members/${store.staff.user._id}`).set("Authorization", store.vendor.auth)).body.error.code).toBe("MEMBER_NOT_FOUND");

        const other = await withStaff();
        const left = await request(app).delete(`/team/restaurants/${other.restaurant._id}/members/${other.staff.user._id}`).set("Authorization", other.staff.auth);
        expect([left.status, left.body.message]).toEqual([200, "You left the team"]);
        expect(await Notification.countDocuments({ userId: other.vendor.user._id, type: "team.left" })).toBe(1);
        expect(await RestaurantMember.countDocuments({ userId: other.staff.user._id })).toBe(0);
    });

    it("are taken off every team when the account is deleted", async () => {
        const store = await withStaff();
        const admin = await makeAuthedUser({ role: "admin" });
        expect((await request(app).delete(`/auth/users/${store.staff.user._id}`).set("Authorization", admin.auth)).status).toBe(200);
        expect(await RestaurantMember.countDocuments({ userId: store.staff.user._id })).toBe(0);
    });
});

describe("handing a restaurant to its owner", () => {
    it("an administrator invites the owner; accepting makes them owner and takes them off the staff", async () => {
        const store = await withStaff();
        const admin = await makeAuthedUser({ role: "admin" });
        const sent = await request(app).post(`/team/restaurants/${store.restaurant._id}/owner-invitation`).set("Authorization", admin.auth).send({ email: store.staff.user.email });
        expect(sent.status).toBe(201);
        // The current owner does not see the handover.
        expect((await request(app).get(`/team/restaurants/${store.restaurant._id}`).set("Authorization", store.vendor.auth)).body.team.invitations).toEqual([]);
        expect((await request(app).get(`/team/restaurants/${store.restaurant._id}`).set("Authorization", admin.auth)).body.team.invitations[0].kind).toBe("owner");

        const token = tokenIn(lastMailTo(store.staff.user.email)?.html);
        const ok = await request(app).post("/team/invitations/accept").set("Authorization", store.staff.auth).send({ token });
        expect(ok.body).toMatchObject({ access: "owner", message: "The restaurant is yours" });
        expect(String((await Restaurant.findById(store.restaurant._id).lean())!.ownerId)).toBe(String(store.staff.user._id));
        expect(await RestaurantMember.countDocuments({ restaurantId: store.restaurant._id })).toBe(0);
        // The previous owner is out.
        expect((await request(app).get(`/restaurants/manage/${store.restaurant._id}`).set("Authorization", store.vendor.auth)).status).toBe(404);
    });
});

describe("requests to join the platform", () => {
    const form = (email: string) => ({
        restaurantName: "Koshary <b>El</b> Tahrir",
        restaurantNameAr: "كشري التحرير",
        cuisines: ["egyptian"],
        city: "Cairo",
        branchCount: 3,
        contactName: "Hassan Ali",
        email,
        phone: "+201112223334",
        message: "Open till 3am",
        language: "en",
    });

    it("submit -> approve: the restaurant is created unlisted and the applicant, once signed up, owns it", async () => {
        const submitted = await request(app).post("/join-requests").send(form("Hassan@Koshary.example"));
        expect(submitted.status).toBe(201);
        expect(Object.keys(submitted.body.request).sort()).toEqual(["_id", "createdAt", "status"]);
        // The receipt repeats nothing the sender typed.
        const receipt = lastMailTo("hassan@koshary.example");
        expect(receipt?.subject).toBe("We received your restaurant's request");
        expect(receipt?.html).not.toContain("Koshary");
        expect((await request(app).post("/join-requests").send(form("hassan@koshary.example"))).body.error.code).toBe("JOIN_REQUEST_PENDING");

        const admin = await makeAuthedUser({ role: "admin" });
        const list = await request(app).get("/join-requests?status=pending").set("Authorization", admin.auth);
        expect(list.body.pending).toBeGreaterThanOrEqual(1);
        const id = submitted.body.request._id;
        expect((await request(app).get(`/join-requests/${id}`).set("Authorization", admin.auth)).body.request.email).toBe("hassan@koshary.example");

        const approved = await request(app).post(`/join-requests/${id}/approve`).set("Authorization", admin.auth).send({ name: "Koshary El Tahrir", commissionRate: 0.12 });
        expect(approved.status).toBe(200);
        expect(approved.body).toMatchObject({ invitationSent: true, request: { status: "approved" }, restaurant: { name: "Koshary El Tahrir", isActive: false, ownerId: null, commissionRate: 0.12 } });
        expect((await request(app).post(`/join-requests/${id}/approve`).set("Authorization", admin.auth).send({})).body.error.code).toBe("JOIN_REQUEST_DECIDED");
        expect((await request(app).post(`/join-requests/${id}/reject`).set("Authorization", admin.auth).send({ reason: "Too late" })).body.error.code).toBe("JOIN_REQUEST_DECIDED");

        // The applicant signs up (a customer account), then accepts.
        const applicant = await makeAuthedUser({ email: "hassan@koshary.example" });
        const token = tokenIn(lastMailTo("hassan@koshary.example")?.html);
        const accepted = await request(app).post("/team/invitations/accept").set("Authorization", applicant.auth).send({ token, switchAccount: true });
        expect(accepted.status).toBe(200);
        expect(accepted.body).toMatchObject({ access: "owner", user: { role: "vendor" } });
        const restaurantId = approved.body.restaurant._id;
        const branch = await request(app).post(`/restaurants/${restaurantId}/branches`).set("Authorization", applicant.auth).send({ name: "Downtown", phone: "+20 2 1111 2222", address: { line1: "Tahrir Square", city: "Cairo" } });
        expect(branch.status).toBe(201);
        // Still unlisted for customers.
        expect((await request(app).get(`/restaurants/${restaurantId}`)).status).toBe(404);
    });

    it("decline emails the reason, escaped, and the applicant may ask again", async () => {
        const submitted = await request(app).post("/join-requests").send(form("again@koshary.example"));
        const admin = await makeAuthedUser({ role: "admin" });
        const declined = await request(app).post(`/join-requests/${submitted.body.request._id}/reject`).set("Authorization", admin.auth).send({ reason: "Not in our <area> yet" });
        expect(declined.status).toBe(200);
        expect(declined.body.request).toMatchObject({ status: "rejected", rejectionReason: "Not in our <area> yet" });
        expect(lastMailTo("again@koshary.example")?.html).toContain("Not in our &lt;area&gt; yet");
        expect((await request(app).post("/join-requests").send(form("again@koshary.example"))).status).toBe(201);
        // Customers cannot see the queue.
        const customer = await makeAuthedUser();
        expect((await request(app).get("/join-requests").set("Authorization", customer.auth)).status).toBe(403);
        expect(await JoinRequest.countDocuments({ email: "again@koshary.example" })).toBe(2);
    });

    it("refuses to approve an administrator's or driver's address", async () => {
        const driver = await makeAuthedUser({ role: "driver" });
        await DriverProfile.create({ userId: driver.user._id, isActive: true });
        const submitted = await request(app).post("/join-requests").send(form(driver.user.email));
        const admin = await makeAuthedUser({ role: "admin" });
        expect((await request(app).post(`/join-requests/${submitted.body.request._id}/approve`).set("Authorization", admin.auth).send({})).body.error.code).toBe("ROLE_CONFLICT");
        expect((await JoinRequest.findById(submitted.body.request._id).lean())!.status).toBe("pending");
    });
});

describe("restaurant owners' coupons", () => {
    const body = (restaurantId?: unknown, code = `OWN${Math.floor(Math.random() * 1e6)}`) => ({
        code,
        discountType: "percentage",
        discountValue: 10,
        expiresAt: new Date(Date.now() + 86_400_000),
        ...(restaurantId ? { restaurantId: String(restaurantId) } : {}),
    });

    it("owners manage coupons for their own restaurants only, without seeing who redeemed them", async () => {
        const mine = await makeVendorBranch();
        const theirs = await makeVendorBranch();
        const second = await makeRestaurant({ ownerId: oid(mine.vendor.user._id) });

        const created = await request(app).post("/coupon").set("Authorization", mine.vendor.auth).send(body(mine.restaurant._id, "MINE10"));
        expect(created.status).toBe(201);
        expect(created.body.coupon).toMatchObject({ code: "MINE10", restaurantId: String(mine.restaurant._id) });
        expect(created.body.coupon.usage).toBeUndefined();
        await request(app).post("/coupon").set("Authorization", mine.vendor.auth).send(body(second._id, "MINE20"));

        const platformWide = await request(app).post("/coupon").set("Authorization", mine.vendor.auth).send(body());
        expect([platformWide.status, platformWide.body.error.details[0].field]).toEqual([422, "restaurantId"]);
        expect((await request(app).post("/coupon").set("Authorization", mine.vendor.auth).send(body(theirs.restaurant._id))).status).toBe(422);

        const foreign = await Coupon.create({ ...body(theirs.restaurant._id, "THEIRS5"), minAmount: 0, maxUses: null, maxUsesPerUser: 1 });
        const platform = await Coupon.create({ ...body(undefined, "PLATFORM5"), minAmount: 0, maxUses: null, maxUsesPerUser: 1 });
        const list = await request(app).get("/coupon").set("Authorization", mine.vendor.auth);
        expect(list.body.coupons.map((c: { code: string }) => c.code).sort()).toEqual(["MINE10", "MINE20"]);
        expect((await request(app).get(`/coupon?restaurantId=${second._id}`).set("Authorization", mine.vendor.auth)).body.coupons.map((c: { code: string }) => c.code)).toEqual(["MINE20"]);
        for (const other of [foreign, platform]) {
            expect((await request(app).get(`/coupon/${other._id}`).set("Authorization", mine.vendor.auth)).status).toBe(404);
            expect((await request(app).patch(`/coupon/${other._id}`).set("Authorization", mine.vendor.auth).send({ isActive: false })).status).toBe(404);
            expect((await request(app).delete(`/coupon/${other._id}`).set("Authorization", mine.vendor.auth)).status).toBe(404);
        }

        const id = created.body.coupon._id;
        expect((await request(app).patch(`/coupon/${id}`).set("Authorization", mine.vendor.auth).send({ restaurantId: null })).status).toBe(422);
        expect((await request(app).patch(`/coupon/${id}`).set("Authorization", mine.vendor.auth).send({ restaurantId: String(theirs.restaurant._id) })).status).toBe(422);
        const moved = await request(app).patch(`/coupon/${id}`).set("Authorization", mine.vendor.auth).send({ restaurantId: String(second._id), discountValue: 15 });
        expect(moved.body.coupon).toMatchObject({ restaurantId: String(second._id), discountValue: 15 });
        expect((await request(app).delete(`/coupon/${id}`).set("Authorization", mine.vendor.auth)).status).toBe(200);

        // Administrators still see everything, usage included.
        const admin = await makeAuthedUser({ role: "admin" });
        const all = await request(app).get("/coupon").set("Authorization", admin.auth);
        expect(all.body.coupons.length).toBeGreaterThanOrEqual(3);
        expect(all.body.coupons[0].usage).toEqual({});
    });
});
