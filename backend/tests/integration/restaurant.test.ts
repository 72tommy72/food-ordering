import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Branch, Restaurant } from "../../src/modules/Restaurant/restaurant.model";
import { AuditEvent } from "../../src/modules/Audit/audit.model";
import { PlatformSettings } from "../../src/modules/Settings/settings.model";
import {
    assertBranchManageable,
    branchScope,
    resolveOrderableBranch,
} from "../../src/modules/Restaurant/restaurant.service";
import { uploadImage, destroyImage } from "../../src/utils/cloud";
import { makeAuthedUser, makeBranch, makeRestaurant, makeUser, makeVendorBranch, makeZone } from "../helpers/factories";

jest.mock("../../src/utils/cloud", () => ({
    uploadImage: jest.fn(),
    destroyImage: jest.fn(),
}));

const mockedUpload = uploadImage as jest.MockedFunction<typeof uploadImage>;
const mockedDestroy = destroyImage as jest.MockedFunction<typeof destroyImage>;
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489", "hex");

beforeEach(() => {
    let n = 0;
    mockedUpload.mockImplementation(async () => {
        n += 1;
        return { url: `https://cdn.test/img${n}.png`, id: `img${n}` };
    });
    mockedDestroy.mockResolvedValue(undefined);
});

const oid = (value: unknown) => value as Types.ObjectId;

describe("POST /restaurants", () => {
    it("an administrator creates a restaurant with images, a unique slug and a vendor owner", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const vendor = await makeUser({ role: "vendor" });

        const create = () =>
            request(app)
                .post("/restaurants")
                .set("Authorization", admin.auth)
                .field("name", "Nile Burger House")
                .field("cuisines", "burgers, sandwiches")
                .field("ownerId", String(vendor._id))
                .attach("logo", PNG, "logo.png");

        const first = await create();
        expect(first.status).toBe(201);
        expect(first.body.restaurant).toMatchObject({
            name: "Nile Burger House",
            slug: "nile-burger-house",
            cuisines: ["burgers", "sandwiches"],
            ownerId: String(vendor._id),
            logo: { url: "https://cdn.test/img1.png", id: "img1" },
            cover: null,
            isActive: true,
        });

        const second = await create();
        expect(second.body.restaurant.slug).toBe("nile-burger-house-2");

        const event = await AuditEvent.findOne({ entity: "restaurant", entityId: first.body.restaurant._id }).lean();
        expect(event?.action).toBe("restaurant.create");
        expect(event?.fields).toEqual(expect.arrayContaining(["name", "cuisines", "logo", "ownerId"]));
    });

    it("refuses a non-vendor owner with 422 OWNER_NOT_VENDOR and creates nothing", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const customer = await makeUser();
        const res = await request(app)
            .post("/restaurants")
            .set("Authorization", admin.auth)
            .send({ name: "Somewhere", cuisines: ["pizza"], ownerId: String(customer._id) });
        expect(res.status).toBe(422);
        expect(res.body.error.code).toBe("OWNER_NOT_VENDOR");
        expect(await Restaurant.countDocuments({})).toBe(0);
    });

    it("refuses an unknown cuisine", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const res = await request(app).post("/restaurants").set("Authorization", admin.auth).send({ name: "X Place", cuisines: ["martian"] });
        expect(res.status).toBe(422);
    });

    it("is for administrators only", async () => {
        const vendor = await makeAuthedUser({ role: "vendor" });
        const res = await request(app).post("/restaurants").set("Authorization", vendor.auth).send({ name: "Mine", cuisines: ["pizza"] });
        expect(res.status).toBe(403);
    });
});

describe("public catalogue", () => {
    it("lists only listed restaurants, never with owner ids, and reports isOpenNow", async () => {
        const vendor = await makeUser({ role: "vendor" });
        const open = await makeRestaurant({ name: "Open Kitchen", ownerId: oid(vendor._id), cuisines: ["pizza"] });
        await makeBranch({ restaurantId: oid(open._id) });
        const paused = await makeRestaurant({ name: "Paused Place", cuisines: ["sushi"] });
        await makeBranch({ restaurantId: oid(paused._id), isAcceptingOrders: false });
        await makeRestaurant({ name: "Hidden", isActive: false });

        const res = await request(app).get("/restaurants");
        expect(res.status).toBe(200);
        const byName = Object.fromEntries(res.body.restaurants.map((r: { name: string }) => [r.name, r]));
        expect(Object.keys(byName).sort()).toEqual(["Open Kitchen", "Paused Place"]);
        expect(byName["Open Kitchen"]).toMatchObject({ branchCount: 1, isOpenNow: true });
        expect(byName["Paused Place"]).toMatchObject({ branchCount: 1, isOpenNow: false });
        expect(JSON.stringify(res.body)).not.toContain("ownerId");

        const pizza = await request(app).get("/restaurants?cuisine=pizza");
        expect(pizza.body.restaurants.map((r: { name: string }) => r.name)).toEqual(["Open Kitchen"]);
    });

    it("shows a restaurant with its branches, and 404s an unlisted one", async () => {
        const restaurant = await makeRestaurant();
        const branch = await makeBranch({ restaurantId: oid(restaurant._id) });
        const hidden = await makeRestaurant({ isActive: false });

        const res = await request(app).get(`/restaurants/${restaurant._id}`);
        expect(res.status).toBe(200);
        expect(res.body.branches).toHaveLength(1);
        expect(res.body.branches[0]).toMatchObject({ _id: String(branch._id), isOpenNow: true, canTakeOrders: true });

        const gone = await request(app).get(`/restaurants/${hidden._id}`);
        expect(gone.status).toBe(404);
        expect(gone.body.error.code).toBe("RESTAURANT_NOT_FOUND");
    });

    it("shows a branch with its restaurant; an unlisted restaurant's branch does not exist", async () => {
        const branch = await makeBranch();
        const res = await request(app).get(`/restaurants/branches/${branch._id}`);
        expect(res.status).toBe(200);
        expect(res.body.restaurant._id).toBe(String(branch.restaurantId));

        const hidden = await makeRestaurant({ isActive: false });
        const hiddenBranch = await makeBranch({ restaurantId: oid(hidden._id) });
        expect((await request(app).get(`/restaurants/branches/${hiddenBranch._id}`)).status).toBe(404);
    });

    it("lists the cuisine vocabulary", async () => {
        const res = await request(app).get("/restaurants/cuisines");
        expect(res.status).toBe(200);
        expect(res.body.cuisines).toContain("egyptian");
    });
});

describe("vendor ownership - 404, never 403", () => {
    it("a vendor sees and edits only their own restaurants", async () => {
        const mine = await makeVendorBranch();
        const theirs = await makeVendorBranch();

        const list = await request(app).get("/restaurants/manage").set("Authorization", mine.vendor.auth);
        expect(list.body.restaurants.map((r: { _id: string }) => r._id)).toEqual([String(mine.restaurant._id)]);

        // Even asking for someone else's ownerId returns only mine.
        const sneaky = await request(app)
            .get(`/restaurants/manage?ownerId=${theirs.vendor.user._id}`)
            .set("Authorization", mine.vendor.auth);
        expect(sneaky.body.restaurants.map((r: { _id: string }) => r._id)).toEqual([String(mine.restaurant._id)]);

        const read = await request(app).get(`/restaurants/manage/${theirs.restaurant._id}`).set("Authorization", mine.vendor.auth);
        expect(read.status).toBe(404);

        const edit = await request(app)
            .patch(`/restaurants/${theirs.restaurant._id}`)
            .set("Authorization", mine.vendor.auth)
            .send({ description: "hijacked" });
        expect(edit.status).toBe(404);

        const ownEdit = await request(app)
            .patch(`/restaurants/${mine.restaurant._id}`)
            .set("Authorization", mine.vendor.auth)
            .send({ description: "Now with vegan patties" });
        expect(ownEdit.status).toBe(200);
        expect(ownEdit.body.restaurant.description).toBe("Now with vegan patties");
    });

    it("a vendor may not move ownership or change the listing", async () => {
        const { vendor, restaurant } = await makeVendorBranch();
        const res = await request(app)
            .patch(`/restaurants/${restaurant._id}`)
            .set("Authorization", vendor.auth)
            .send({ isActive: false });
        expect(res.status).toBe(403);
        expect((await Restaurant.findById(restaurant._id))?.isActive).toBe(true);
    });

    it("a vendor cannot touch another vendor's branch", async () => {
        const mine = await makeVendorBranch();
        const theirs = await makeVendorBranch();

        const edit = await request(app)
            .patch(`/restaurants/branches/${theirs.branch._id}`)
            .set("Authorization", mine.vendor.auth)
            .send({ isAcceptingOrders: false });
        expect(edit.status).toBe(404);
        expect(edit.body.error.code).toBe("BRANCH_NOT_FOUND");

        const hours = await request(app)
            .put(`/restaurants/branches/${theirs.branch._id}/hours`)
            .set("Authorization", mine.vendor.auth)
            .send({ openingHours: [] });
        expect(hours.status).toBe(404);

        const del = await request(app).delete(`/restaurants/branches/${theirs.branch._id}`).set("Authorization", mine.vendor.auth);
        expect(del.status).toBe(404);

        const add = await request(app)
            .post(`/restaurants/${theirs.restaurant._id}/branches`)
            .set("Authorization", mine.vendor.auth)
            .send({ name: "Pirate", address: { line1: "1 Some Road", city: "Cairo" }, phone: "0100" });
        expect(add.status).toBe(404);

        expect(await Branch.countDocuments({ restaurantId: theirs.restaurant._id })).toBe(1);
        expect((await Branch.findById(theirs.branch._id))?.isAcceptingOrders).toBe(true);
    });

    it("an administrator can clear the owner with an empty form value", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const { restaurant } = await makeVendorBranch();
        const res = await request(app)
            .patch(`/restaurants/${restaurant._id}`)
            .set("Authorization", admin.auth)
            .field("ownerId", "");
        expect(res.status).toBe(200);
        expect(res.body.restaurant.ownerId).toBeNull();
        expect((await Restaurant.findById(restaurant._id))?.ownerId).toBeUndefined();
    });

    it("an empty edit with no image is a 422", async () => {
        const { vendor, restaurant } = await makeVendorBranch();
        const res = await request(app).patch(`/restaurants/${restaurant._id}`).set("Authorization", vendor.auth).send({});
        expect(res.status).toBe(422);
    });

    it("replacing a logo removes the old image", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const created = await request(app)
            .post("/restaurants")
            .set("Authorization", admin.auth)
            .field("name", "Logo Swap")
            .field("cuisines", "pizza")
            .attach("logo", PNG, "a.png");
        const res = await request(app)
            .patch(`/restaurants/${created.body.restaurant._id}`)
            .set("Authorization", admin.auth)
            .attach("logo", PNG, "b.png");
        expect(res.status).toBe(200);
        expect(res.body.restaurant.logo.id).toBe("img2");
        expect(mockedDestroy).toHaveBeenCalledWith("img1");
    });
});

describe("branches", () => {
    it("an owner opens a branch serving existing zones, with normalised hours", async () => {
        const { vendor, restaurant } = await makeVendorBranch();
        const zone = await makeZone();
        const res = await request(app)
            .post(`/restaurants/${restaurant._id}/branches`)
            .set("Authorization", vendor.auth)
            .send({
                name: "Maadi",
                address: { line1: "Road 9", area: "Maadi", city: "Cairo" },
                phone: "+20 2 2358 0000",
                openingHours: [
                    { day: 6, open: "10:00", close: "22:00" },
                    { day: 1, open: "10:00", close: "22:00" },
                ],
                servesZones: [String(zone._id), String(zone._id)],
            });

        expect(res.status).toBe(201);
        expect(res.body.branch).toMatchObject({ name: "Maadi", preparationMinutes: 20, servesZones: [String(zone._id)] });
        expect(res.body.branch.openingHours.map((h: { day: number }) => h.day)).toEqual([1, 6]);
    });

    it("refuses an unknown zone with 422 ZONE_NOT_FOUND and a bad time with 422", async () => {
        const { vendor, restaurant } = await makeVendorBranch();
        const base = { name: "Giza", address: { line1: "Pyramids Road", city: "Giza" }, phone: "0100" };

        const zone = await request(app)
            .post(`/restaurants/${restaurant._id}/branches`)
            .set("Authorization", vendor.auth)
            .send({ ...base, servesZones: [String(new Types.ObjectId())] });
        expect(zone.status).toBe(422);
        expect(zone.body.error.code).toBe("ZONE_NOT_FOUND");

        const time = await request(app)
            .post(`/restaurants/${restaurant._id}/branches`)
            .set("Authorization", vendor.auth)
            .send({ ...base, openingHours: [{ day: 1, open: "25:00", close: "10:00" }] });
        expect(time.status).toBe(422);
    });

    it("pausing a branch turns canTakeOrders off and is audited", async () => {
        const { vendor, branch } = await makeVendorBranch();
        const res = await request(app)
            .patch(`/restaurants/branches/${branch._id}`)
            .set("Authorization", vendor.auth)
            .send({ isAcceptingOrders: false });
        expect(res.status).toBe(200);
        expect(res.body.branch).toMatchObject({ isAcceptingOrders: false, canTakeOrders: false, isOpenNow: true });

        const event = await AuditEvent.findOne({ entity: "branch", entityId: String(branch._id) }).lean();
        expect(event).toMatchObject({ action: "branch.update", fields: ["isAcceptingOrders"], actorRole: "vendor" });
    });

    it("replaces the weekly hours; an empty list means always open", async () => {
        const { vendor, branch } = await makeVendorBranch();
        // One window, three days from today in any time zone: closed right now, whenever the test runs.
        const closedAllWeek = await request(app)
            .put(`/restaurants/branches/${branch._id}/hours`)
            .set("Authorization", vendor.auth)
            .send({ openingHours: [{ day: (new Date().getUTCDay() + 3) % 7, open: "10:00", close: "11:00" }] });
        expect(closedAllWeek.status).toBe(200);
        expect(closedAllWeek.body.branch.isOpenNow).toBe(false);

        const always = await request(app)
            .put(`/restaurants/branches/${branch._id}/hours`)
            .set("Authorization", vendor.auth)
            .send({ openingHours: [] });
        expect(always.body.branch).toMatchObject({ openingHours: [], isOpenNow: true });
    });

    it("deleting: a restaurant with branches is refused, then allowed once they are gone", async () => {
        const admin = await makeAuthedUser({ role: "admin" });
        const { vendor, restaurant, branch } = await makeVendorBranch();

        const refused = await request(app).delete(`/restaurants/${restaurant._id}`).set("Authorization", admin.auth);
        expect(refused.status).toBe(409);
        expect(refused.body.error.code).toBe("RESTAURANT_HAS_BRANCHES");

        expect((await request(app).delete(`/restaurants/branches/${branch._id}`).set("Authorization", vendor.auth)).status).toBe(200);
        expect((await request(app).delete(`/restaurants/${restaurant._id}`).set("Authorization", admin.auth)).status).toBe(200);
        expect(await Restaurant.countDocuments({})).toBe(0);
    });
});

describe("the scope helpers other modules rely on", () => {
    it("branchScope: everything for an admin, own branches for a vendor, refusal for others", async () => {
        const mine = await makeVendorBranch();
        const second = await makeBranch({ restaurantId: oid(mine.restaurant._id) });
        await makeVendorBranch();
        const emptyVendor = await makeUser({ role: "vendor" });

        expect(await branchScope({ id: "x", role: "admin" }, "own")).toBeUndefined();
        const scope = await branchScope({ id: String(mine.vendor.user._id), role: "vendor" }, "operate");
        expect(scope?.sort()).toEqual([String(mine.branch._id), String(second._id)].sort());
        expect(await branchScope({ id: String(emptyVendor._id), role: "vendor" }, "own")).toEqual([]);
        await expect(branchScope({ id: "x", role: "customer" }, "operate")).rejects.toMatchObject({ statusCode: 403 });
    });

    it("assertBranchManageable: 404 for another vendor's branch", async () => {
        const mine = await makeVendorBranch();
        const theirs = await makeVendorBranch();
        const actor = { id: String(mine.vendor.user._id), role: "vendor" as const };
        await expect(assertBranchManageable(actor, String(mine.branch._id))).resolves.toBeDefined();
        await expect(assertBranchManageable(actor, String(theirs.branch._id))).rejects.toMatchObject({ statusCode: 404 });
    });

    it("resolveOrderableBranch: 404 unlisted, 409 BRANCH_CLOSED paused or out of hours", async () => {
        const open = await makeBranch();
        await expect(resolveOrderableBranch(String(open._id))).resolves.toBeDefined();

        const paused = await makeBranch({ isAcceptingOrders: false });
        await expect(resolveOrderableBranch(String(paused._id))).rejects.toMatchObject({ statusCode: 409, code: "BRANCH_CLOSED" });

        const otherDay = (new Date().getUTCDay() + 3) % 7;
        const closed = await makeBranch({ openingHours: [{ day: otherDay, open: "10:00", close: "11:00" }] });
        await expect(resolveOrderableBranch(String(closed._id))).rejects.toMatchObject({ code: "BRANCH_CLOSED" });

        const hidden = await makeRestaurant({ isActive: false });
        const hiddenBranch = await makeBranch({ restaurantId: oid(hidden._id) });
        await expect(resolveOrderableBranch(String(hiddenBranch._id))).rejects.toMatchObject({ statusCode: 404 });
    });

    it("reads hours in the platform time zone", async () => {
        await PlatformSettings.create({ key: "platform", timezone: "UTC" });
        const now = new Date();
        const branch = await makeBranch({
            openingHours: [{ day: now.getUTCDay(), open: "00:00", close: "23:59" }],
        });
        // Inside today's UTC window unless the test runs in the last minute of the UTC day.
        if (now.getUTCHours() * 60 + now.getUTCMinutes() < 23 * 60 + 59) {
            await expect(resolveOrderableBranch(String(branch._id))).resolves.toBeDefined();
        }
    });
});
