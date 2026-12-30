import request from "supertest";
import { Types } from "mongoose";
import app from "../../src/app";
import { Product } from "../../src/modules/Product/product.model";
import { Favorite } from "../../src/modules/Favorite/favorite.model";
import { Restaurant } from "../../src/modules/Restaurant/restaurant.model";
import { makeAuthedUser, makeBranch, makeCategory, makeProduct, makeRestaurant, makeZone } from "../helpers/factories";

/**
 * Search, favourites, and the restaurant list's zone filter and sort - how a
 * customer finds food and finds it again.
 */

const oid = (v: unknown) => v as Types.ObjectId;

async function seedCatalogue() {
    const burgers = await makeRestaurant({ name: "Nile Burger House", cuisines: ["burgers"] });
    const sushi = await makeRestaurant({ name: "Tokyo Roll", cuisines: ["sushi"] });
    const hidden = await makeRestaurant({ name: "Burger Secret", cuisines: ["burgers"], isActive: false });
    await Restaurant.updateOne({ _id: sushi._id }, { $set: { description: "Fresh rolls and a proper chicken katsu" } });

    const burgerBranch = await makeBranch({ restaurantId: oid(burgers._id) });
    const sushiBranch = await makeBranch({ restaurantId: oid(sushi._id) });
    const hiddenBranch = await makeBranch({ restaurantId: oid(hidden._id) });

    const desserts = await makeCategory("Desserts");
    const base = { description: "house special", image: { url: "u", id: "i" }, quantity: 5 };
    await Product.create({ ...base, branchId: burgerBranch._id, name: "Chicken Burger", price: 150 });
    await Product.create({ ...base, branchId: burgerBranch._id, name: "Cheeseburger", price: 140 });
    await Product.create({ ...base, branchId: burgerBranch._id, name: "Molten Cake", price: 90, category: desserts._id });
    await Product.create({ ...base, branchId: burgerBranch._id, name: "Burger Of The Past", price: 1, available: false });
    await Product.create({ ...base, branchId: sushiBranch._id, name: "Salmon Roll", price: 220 });
    await Product.create({ ...base, branchId: hiddenBranch._id, name: "Hidden Burger", price: 100 });

    return { burgers, sushi, hidden, burgerBranch, sushiBranch };
}

const names = (items: Array<{ name: string }>) => items.map((i) => i.name).sort();

describe("GET /search", () => {
    it("finds restaurants by cuisine word and dishes by any-order terms, only from listed restaurants", async () => {
        await seedCatalogue();
        const res = await request(app).get("/search?q=burgers");

        expect(res.status).toBe(200);
        expect(res.body.cuisines).toEqual(["burgers"]);
        expect(names(res.body.restaurants)).toEqual(["Nile Burger House"]);
        expect(names(res.body.products)).toEqual(["Cheeseburger", "Chicken Burger"]);
    });

    it("matches terms in any order and across name and description", async () => {
        await seedCatalogue();
        const products = await request(app).get("/search/products?q=burger chicken");
        expect(names(products.body.products)).toEqual(["Chicken Burger"]);

        const restaurants = await request(app).get("/search/restaurants?q=katsu");
        expect(names(restaurants.body.restaurants)).toEqual(["Tokyo Roll"]);

        // Matched by cuisine alone: "sushi" appears in neither its name nor its description.
        const byCuisine = await request(app).get("/search/restaurants?q=sushi");
        expect(names(byCuisine.body.restaurants)).toEqual(["Tokyo Roll"]);
    });

    it("finds a dish by its category name", async () => {
        await seedCatalogue();
        const res = await request(app).get("/search/products?q=dessert");
        expect(names(res.body.products)).toEqual(["Molten Cake"]);
    });

    it("searches one branch's menu with branchId, and pages", async () => {
        const { sushiBranch } = await seedCatalogue();
        const one = await request(app).get(`/search/products?q=roll&branchId=${sushiBranch._id}`);
        expect(names(one.body.products)).toEqual(["Salmon Roll"]);

        const paged = await request(app).get("/search/products?q=burger&limit=1&page=2");
        expect(paged.body.pagination).toMatchObject({ page: 2, limit: 1, total: 2 });
        expect(paged.body.products).toHaveLength(1);
    });

    it("treats regex metacharacters literally and refuses one-character queries", async () => {
        await seedCatalogue();
        expect((await request(app).get("/search?q=.*")).body.products).toEqual([]);
        const short = await request(app).get("/search?q=b");
        expect(short.status).toBe(422);
        expect((await request(app).get("/search")).status).toBe(422);
    });
});

describe("GET /search facets and refinements", () => {
    /** Two restaurants that both match "kitchen", carrying a food type and a kitchen each. */
    async function seedTwoKitchens() {
        const pasta = await makeRestaurant({ name: "O's Pasta", cuisines: ["italian", "pizza"] });
        const burger = await makeRestaurant({ name: "Nile Burger House", cuisines: ["burgers", "sandwiches"] });
        await Restaurant.updateMany({ _id: { $in: [pasta._id, burger._id] } }, { $set: { description: "a proper kitchen" } });
        await makeBranch({ restaurantId: oid(pasta._id) });
        await makeBranch({ restaurantId: oid(burger._id) });
        return { pasta, burger };
    }

    it("splits the facets of the matches into food type and cuisine", async () => {
        await seedTwoKitchens();
        const res = await request(app).get("/search?q=kitchen");

        expect(res.status).toBe(200);
        const [dish, kitchen] = res.body.facets.groups;
        expect(dish.key).toBe("dish");
        expect(dish.values.map((v: { cuisine: string }) => v.cuisine).sort()).toEqual(["burgers", "pizza", "sandwiches"]);
        expect(kitchen.key).toBe("cuisine");
        expect(kitchen.values.map((v: { cuisine: string }) => v.cuisine)).toEqual(["italian"]);
        // Counted per restaurant, and the flat list carries the same values with their dimension.
        expect(dish.values.find((v: { cuisine: string }) => v.cuisine === "burgers").count).toBe(1);
        expect(res.body.facets.cuisines).toHaveLength(4);
        expect(res.body.facets.cuisines.find((v: { cuisine: string }) => v.cuisine === "italian").group).toBe("cuisine");
    });

    it("narrows on a food type and a kitchen together, and on either one alone", async () => {
        await seedTwoKitchens();

        const both = await request(app).get("/search?q=kitchen&cuisines=italian,pizza");
        expect(names(both.body.restaurants)).toEqual(["O's Pasta"]);

        // One from each dimension that no single restaurant carries: nothing matches.
        const crossed = await request(app).get("/search?q=kitchen&cuisines=italian,burgers");
        expect(crossed.body.restaurants).toEqual([]);

        const one = await request(app).get("/search?q=kitchen&cuisines=pizza");
        expect(names(one.body.restaurants)).toEqual(["O's Pasta"]);
    });
});

describe("GET /search/suggest", () => {
    it("suggests names that start with the query: restaurants, distinct dishes, cuisines", async () => {
        await seedCatalogue();
        await makeProduct({ name: "Burger Deluxe" });
        await makeProduct({ name: "Burger Deluxe" });

        const res = await request(app).get("/search/suggest?q=bur");

        expect(res.status).toBe(200);
        const byType = (type: string) => res.body.suggestions.filter((s: { type: string }) => s.type === type).map((s: { name: string }) => s.name);
        expect(byType("restaurant")).toEqual([]);
        expect(byType("product")).toEqual(["Burger Deluxe"]);
        expect(byType("cuisine")).toEqual(["burgers"]);

        const nile = await request(app).get("/search/suggest?q=nile");
        expect(nile.body.suggestions[0]).toMatchObject({ type: "restaurant", name: "Nile Burger House" });
    });
});

describe("GET /restaurants - zone filter and sort", () => {
    it("lists only restaurants delivering to a zone, and sorts by rating", async () => {
        const zone = await makeZone();
        const near = await makeRestaurant({ name: "Near" });
        const far = await makeRestaurant({ name: "Far" });
        const top = await makeRestaurant({ name: "Top" });
        await makeBranch({ restaurantId: oid(near._id), servesZones: [oid(zone._id)] });
        await makeBranch({ restaurantId: oid(top._id), servesZones: [oid(zone._id)] });
        await makeBranch({ restaurantId: oid(far._id) });
        await Restaurant.updateOne({ _id: top._id }, { $set: { ratingAverage: 4.8, ratingCount: 20 } });
        await Restaurant.updateOne({ _id: near._id }, { $set: { ratingAverage: 3.9, ratingCount: 5 } });

        const res = await request(app).get(`/restaurants?zoneId=${zone._id}&sort=rating`);
        expect(res.body.restaurants.map((r: { name: string }) => r.name)).toEqual(["Top", "Near"]);
        expect(res.body.restaurants[0].rating).toEqual({ average: 4.8, count: 20 });

        const nowhere = await request(app).get(`/restaurants?zoneId=${new Types.ObjectId()}`);
        expect(nowhere.body.restaurants).toEqual([]);
    });
});

describe("favourites", () => {
    it("hearts are idempotent, resolved in newest-first order, and ids are available alone", async () => {
        const { auth } = await makeAuthedUser();
        const { burgers } = await seedCatalogue();
        const cake = await Product.findOne({ name: "Molten Cake" });

        expect((await request(app).put(`/favorites/restaurant/${burgers._id}`).set("Authorization", auth)).status).toBe(200);
        expect((await request(app).put(`/favorites/restaurant/${burgers._id}`).set("Authorization", auth)).status).toBe(200);
        const heart = await request(app).put(`/favorites/product/${cake!._id}`).set("Authorization", auth);
        expect(heart.body.favorite).toEqual({ kind: "product", id: String(cake!._id), isFavorite: true });
        expect(await Favorite.countDocuments({})).toBe(2);

        const list = await request(app).get("/favorites").set("Authorization", auth);
        expect(list.body.restaurants.map((r: { name: string }) => r.name)).toEqual(["Nile Burger House"]);
        expect(list.body.products.map((p: { name: string }) => p.name)).toEqual(["Molten Cake"]);

        const onlyProducts = await request(app).get("/favorites?kind=product").set("Authorization", auth);
        expect(onlyProducts.body.restaurants).toEqual([]);

        const ids = await request(app).get("/favorites/ids").set("Authorization", auth);
        expect(ids.body).toMatchObject({ restaurants: [String(burgers._id)], products: [String(cake!._id)] });

        expect((await request(app).delete(`/favorites/product/${cake!._id}`).set("Authorization", auth)).status).toBe(200);
        expect((await request(app).delete(`/favorites/product/${cake!._id}`).set("Authorization", auth)).status).toBe(200);
        expect(await Favorite.countDocuments({})).toBe(1);
    });

    it("cannot heart what a customer cannot see", async () => {
        const { auth } = await makeAuthedUser();
        const { hidden } = await seedCatalogue();
        const retired = await Product.findOne({ name: "Burger Of The Past" });
        const secret = await Product.findOne({ name: "Hidden Burger" });

        expect((await request(app).put(`/favorites/restaurant/${hidden._id}`).set("Authorization", auth)).body.error.code).toBe("RESTAURANT_NOT_FOUND");
        expect((await request(app).put(`/favorites/product/${retired!._id}`).set("Authorization", auth)).status).toBe(404);
        expect((await request(app).put(`/favorites/product/${secret!._id}`).set("Authorization", auth)).status).toBe(404);
        expect((await request(app).put(`/favorites/dish/${secret!._id}`).set("Authorization", auth)).status).toBe(422);
    });

    it("drops a favourite whose restaurant was later unlisted, without breaking the list", async () => {
        const { auth } = await makeAuthedUser();
        const { burgers } = await seedCatalogue();
        await request(app).put(`/favorites/restaurant/${burgers._id}`).set("Authorization", auth);
        await Restaurant.updateOne({ _id: burgers._id }, { $set: { isActive: false } });

        const list = await request(app).get("/favorites").set("Authorization", auth);
        expect(list.status).toBe(200);
        expect(list.body.restaurants).toEqual([]);
    });

    it("keeps each customer's hearts separate, and is for customers only", async () => {
        const a = await makeAuthedUser();
        const b = await makeAuthedUser();
        const vendor = await makeAuthedUser({ role: "vendor" });
        const { burgers } = await seedCatalogue();
        await request(app).put(`/favorites/restaurant/${burgers._id}`).set("Authorization", a.auth);

        expect((await request(app).get("/favorites/ids").set("Authorization", b.auth)).body.restaurants).toEqual([]);
        expect((await request(app).get("/favorites").set("Authorization", vendor.auth)).status).toBe(403);
        expect((await request(app).get("/favorites")).status).toBe(401);
    });
});
