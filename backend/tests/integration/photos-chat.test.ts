import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { OrderIssue, IssueMessage } from "../../src/modules/Issue/issue.model";
import { OrderChatMessage } from "../../src/modules/Chat/chat.model";
import { DriverProfile } from "../../src/modules/Driver/driver.model";
import { Notification } from "../../src/modules/Notification/notification.model";
import { makeAuthedUser, makeBurger, makeStorefront, pick } from "../helpers/factories";

/** The restaurant offers the delivery, the driver takes it - the two calls one placement is. */
const assignAndAccept = async (vendorAuth: string, orderId: string, driver: { user: { _id: unknown }; auth: string }) => {
    const offered = await request(app).put(`/order/manage/${orderId}/driver`).set("Authorization", vendorAuth).send({ driverId: String(driver.user._id) });
    if (offered.status !== 200) return offered;
    return request(app).post(`/order/driver/${orderId}/accept`).set("Authorization", driver.auth);
};


/** Photos on complaints, and the customer-driver chat on an order. */

let uploads = 0;
jest.mock("../../src/utils/cloud", () => ({
    uploadImage: jest.fn(async () => {
        uploads += 1;
        return { url: `https://cdn.example/issue-${uploads}.jpg`, id: `issues/photos/${uploads}` };
    }),
    destroyImage: jest.fn(async () => undefined),
}));
const cloud = jest.requireMock("../../src/utils/cloud") as { uploadImage: jest.Mock; destroyImage: jest.Mock };

const PNG = Buffer.from("fake-png-bytes");
const oid = (v: unknown) => v as Types.ObjectId;

async function orderAt(stage: "accepted" | "delivered") {
    const store = await makeStorefront();
    const burger = await makeBurger(oid(store.branch._id), { price: 100 });
    await request(app).post("/cart/items").set("Authorization", store.customer.auth).send({ productId: String(burger._id), quantity: 2, selections: pick(burger, { Size: ["Single"] }) });
    const placed = await request(app).post("/order/checkout").set("Authorization", store.customer.auth).send({ addressId: String(store.address._id), paymentMethod: "cash" });
    const orderId: string = placed.body.order._id;
    await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", store.vendor.auth).send({ status: "processing" });
    if (stage === "delivered") await request(app).patch(`/order/manage/${orderId}/status`).set("Authorization", store.vendor.auth).send({ status: "delivered" });
    return { ...store, burger, orderId };
}

describe("photos on complaints", () => {
    it("a report carries up to 3 photos, with items as a JSON string in the form", async () => {
        const s = await orderAt("delivered");
        const res = await request(app)
            .post("/issues")
            .set("Authorization", s.customer.auth)
            .field("orderId", s.orderId)
            .field("category", "damaged")
            .field("description", "The bag was torn open")
            .field("items", JSON.stringify([{ productId: String(s.burger._id), quantity: 1 }]))
            .attach("photos", PNG, { filename: "a.png", contentType: "image/png" })
            .attach("photos", PNG, { filename: "b.png", contentType: "image/png" });
        expect(res.status).toBe(201);
        expect(res.body.issue.photos).toHaveLength(2);
        expect(res.body.issue.photos[0].url).toMatch(/^https:\/\/cdn\.example\//);
        expect(res.body.issue.items).toEqual([{ productId: String(s.burger._id), name: "Smash Burger", quantity: 1 }]);

        // The restaurant sees them; a reply can be photos only.
        const seen = await request(app).get(`/issues/${res.body.issue._id}`).set("Authorization", s.vendor.auth);
        expect(seen.body.issue.photos).toHaveLength(2);
        const reply = await request(app).post(`/issues/${res.body.issue._id}/messages`).set("Authorization", s.vendor.auth).attach("photos", PNG, { filename: "c.png", contentType: "image/png" });
        expect(reply.status).toBe(201);
        expect(reply.body.posted).toMatchObject({ body: "", photos: [{ url: expect.any(String) }] });
        // Neither text nor photo.
        const empty = await request(app).post(`/issues/${res.body.issue._id}/messages`).set("Authorization", s.customer.auth).send({ body: "  " });
        expect([empty.status, empty.body.error.details[0].field]).toEqual([422, "body"]);
        // JSON still works.
        expect((await request(app).post(`/issues/${res.body.issue._id}/messages`).set("Authorization", s.customer.auth).send({ body: "Thanks" })).status).toBe(201);
    });

    it("refuses a fourth photo, a bad file type and malformed items before storing anything", async () => {
        const s = await orderAt("delivered");
        cloud.uploadImage.mockClear();
        let form = request(app).post("/issues").set("Authorization", s.customer.auth).field("orderId", s.orderId).field("category", "quality").field("description", "Cold food all round");
        for (const name of ["1", "2", "3", "4"]) form = form.attach("photos", PNG, { filename: `${name}.png`, contentType: "image/png" });
        const tooMany = await form;
        expect([tooMany.status, tooMany.body.error.code]).toEqual([400, "UPLOAD_REJECTED"]);

        const pdf = await request(app).post("/issues").set("Authorization", s.customer.auth).field("orderId", s.orderId).field("category", "quality").field("description", "Cold food all round").attach("photos", PNG, { filename: "x.pdf", contentType: "application/pdf" });
        expect(pdf.status).toBe(415);

        const badItems = await request(app).post("/issues").set("Authorization", s.customer.auth).field("orderId", s.orderId).field("category", "quality").field("description", "Cold food all round").field("items", "not json");
        expect(badItems.status).toBe(422);
        expect(cloud.uploadImage).not.toHaveBeenCalled();
        expect(await OrderIssue.countDocuments({ orderId: s.orderId })).toBe(0);
    });

    it("removes the photos already stored when one upload fails, and on a duplicate report", async () => {
        const s = await orderAt("delivered");
        cloud.destroyImage.mockClear();
        cloud.uploadImage.mockImplementationOnce(async () => ({ url: "https://cdn.example/ok.jpg", id: "ok-1" })).mockImplementationOnce(async () => {
            throw new Error("cloud down");
        });
        const failed = await request(app)
            .post("/issues")
            .set("Authorization", s.customer.auth)
            .field("orderId", s.orderId)
            .field("category", "quality")
            .field("description", "Cold food all round")
            .attach("photos", PNG, { filename: "a.png", contentType: "image/png" })
            .attach("photos", PNG, { filename: "b.png", contentType: "image/png" });
        expect(failed.status).toBe(500);
        expect(cloud.destroyImage).toHaveBeenCalledWith("ok-1");
        expect(await OrderIssue.countDocuments({ orderId: s.orderId })).toBe(0);

        expect((await request(app).post("/issues").set("Authorization", s.customer.auth).send({ orderId: s.orderId, category: "quality", description: "Cold food all round" })).status).toBe(201);
        cloud.uploadImage.mockClear();
        const dup = await request(app).post("/issues").set("Authorization", s.customer.auth).field("orderId", s.orderId).field("category", "late").field("description", "And it was late").attach("photos", PNG, { filename: "a.png", contentType: "image/png" });
        expect(dup.body.error.code).toBe("ISSUE_EXISTS");
        expect(cloud.uploadImage).not.toHaveBeenCalled();
    });

    it("an account deletion removes the customer's photos with their words", async () => {
        const s = await orderAt("delivered");
        const res = await request(app).post("/issues").set("Authorization", s.customer.auth).field("orderId", s.orderId).field("category", "damaged").field("description", "Torn bag").attach("photos", PNG, { filename: "a.png", contentType: "image/png" });
        await request(app).post(`/issues/${res.body.issue._id}/messages`).set("Authorization", s.customer.auth).attach("photos", PNG, { filename: "b.png", contentType: "image/png" });
        cloud.destroyImage.mockClear();
        const admin = await makeAuthedUser({ role: "admin" });
        expect((await request(app).delete(`/auth/users/${s.customer.user._id}`).set("Authorization", admin.auth)).status).toBe(200);
        expect(cloud.destroyImage).toHaveBeenCalledTimes(2);
        expect((await OrderIssue.findById(res.body.issue._id).lean())!.photos).toEqual([]);
        expect((await IssueMessage.find({ issueId: res.body.issue._id }).lean()).every((m) => (m.photos ?? []).length === 0)).toBe(true);
    });
});

describe("the customer-driver chat", () => {
    async function withDriver() {
        const s = await orderAt("accepted");
        const rider = await makeAuthedUser({ role: "driver" });
        await DriverProfile.create({ userId: rider.user._id, isActive: true, onShift: true });
        expect((await assignAndAccept(s.vendor.auth, s.orderId, rider)).status).toBe(200);
        return { ...s, rider };
    }
    const send = (auth: string, orderId: string, body: string) => request(app).post(`/chat/orders/${orderId}/messages`).set("Authorization", auth).send({ body });

    it("the customer and the assigned driver talk; the restaurant and support can read; seen marks and badges", async () => {
        const s = await withDriver();
        const fromDriver = await send(s.rider.auth, s.orderId, "I'm at the gate - which building?");
        expect(fromDriver.status).toBe(201);
        expect(fromDriver.body.sent).toMatchObject({ senderRole: "driver", mine: true, readAt: null });
        expect(await Notification.countDocuments({ userId: s.customer.user._id, type: "chat.message" })).toBe(1);

        expect((await request(app).get(`/chat/orders/${s.orderId}/unread`).set("Authorization", s.customer.auth)).body).toMatchObject({ unread: 1, open: true });
        const opened = await request(app).get(`/chat/orders/${s.orderId}`).set("Authorization", s.customer.auth);
        expect(opened.body.chat).toMatchObject({ open: true, driver: { _id: String(s.rider.user._id) }, messages: [{ senderRole: "driver", mine: false }] });
        expect((await request(app).get(`/chat/orders/${s.orderId}/unread`).set("Authorization", s.customer.auth)).body.unread).toBe(0);

        expect((await send(s.customer.auth, s.orderId, "Building 12, the green door")).status).toBe(201);
        // A second message within the minute: live only, no second notification.
        await send(s.customer.auth, s.orderId, "Third floor");
        expect(await Notification.countDocuments({ userId: s.rider.user._id, type: "chat.message" })).toBe(1);

        const asDriver = await request(app).get(`/chat/orders/${s.orderId}`).set("Authorization", s.rider.auth);
        expect(asDriver.body.chat.messages.map((m: { body: string }) => m.body)).toEqual(["I'm at the gate - which building?", "Building 12, the green door", "Third floor"]);
        expect(asDriver.body.chat.messages[0].readAt).not.toBeNull();

        const admin = await makeAuthedUser({ role: "admin" });
        expect((await request(app).get(`/chat/orders/${s.orderId}`).set("Authorization", admin.auth)).body.chat.messages).toHaveLength(3);
        expect((await request(app).get(`/chat/orders/${s.orderId}`).set("Authorization", s.vendor.auth)).body.chat.messages).toHaveLength(3);
        // Reading is not writing.
        expect((await send(s.vendor.auth, s.orderId, "hi")).status).toBe(403);
    });

    it("others cannot read; no driver - unavailable; finished - closed; a driver taken off loses it", async () => {
        const s = await orderAt("accepted");
        const stranger = await makeAuthedUser();
        expect((await request(app).get(`/chat/orders/${s.orderId}`).set("Authorization", stranger.auth)).status).toBe(404);
        expect((await send(s.customer.auth, s.orderId, "Hello?")).body.error.code).toBe("CHAT_UNAVAILABLE");

        const d = await withDriver();
        await send(d.rider.auth, d.orderId, "On my way");
        const otherVendor = await makeStorefront();
        expect((await request(app).get(`/chat/orders/${d.orderId}`).set("Authorization", otherVendor.vendor.auth)).status).toBe(404);

        expect((await request(app).delete(`/order/manage/${d.orderId}/driver`).set("Authorization", d.vendor.auth)).status).toBe(200);
        expect((await request(app).get(`/chat/orders/${d.orderId}`).set("Authorization", d.rider.auth)).status).toBe(404);
        expect((await send(d.rider.auth, d.orderId, "Still there?")).status).toBe(404);

        const e = await withDriver();
        await request(app).patch(`/order/manage/${e.orderId}/status`).set("Authorization", e.vendor.auth).send({ status: "delivered" });
        expect((await send(e.customer.auth, e.orderId, "Thanks!")).body.error.code).toBe("CHAT_CLOSED");
        expect((await request(app).get(`/chat/orders/${e.orderId}`).set("Authorization", e.customer.auth)).body.chat.open).toBe(false);
    });

    it("an account deletion keeps the thread but not the words", async () => {
        const s = await withDriver();
        await send(s.customer.auth, s.orderId, "My flat is 4B");
        await request(app).patch(`/order/manage/${s.orderId}/status`).set("Authorization", s.vendor.auth).send({ status: "delivered" });
        const admin = await makeAuthedUser({ role: "admin" });
        await request(app).delete(`/auth/users/${s.customer.user._id}`).set("Authorization", admin.auth);
        const left = await OrderChatMessage.find({ orderId: s.orderId }).lean();
        expect(left.map((m) => m.body)).toEqual(["[deleted]"]);
    });
});
