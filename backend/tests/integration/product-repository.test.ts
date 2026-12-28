import { Types } from "mongoose";
import { productRepository } from "../../src/modules/Product/product.repository";
import { Product } from "../../src/modules/Product/product.model";
import { ListProductsQuery } from "../../src/modules/Product/product.types";
import { makeCategory } from "../helpers/factories";

/**
 * The repository is tested against a real database, not a mock: its whole job is
 * to produce correct queries, and a mock would only assert that the code calls
 * the functions it was written to call.
 */

const query = (overrides: Partial<ListProductsQuery> = {}): ListProductsQuery => ({
    page: 1,
    limit: 20,
    sort: { field: "createdAt", direction: "desc" },
    ...overrides,
});

const attributes = async (overrides: Record<string, unknown> = {}) => {
    const category = await makeCategory();
    return {
        name: "Margherita",
        description: "Classic pizza",
        price: 10,
        quantity: 5,
        available: true,
        category: String(category._id),
        image: { url: "https://cdn/x.png", id: "x" },
        createdBy: String(new Types.ObjectId()),
        branchId: String(new Types.ObjectId()),
        optionGroups: [],
        ...overrides,
    };
};

describe("productRepository.create", () => {
    it("persists the product and returns it with the category populated", async () => {
        const attrs = await attributes();
        const created = await productRepository.create(attrs);

        expect(created._id).toBeDefined();
        expect(created.name).toBe("Margherita");
        expect(created.category).toMatchObject({ name: expect.any(String) });

        const inDb = await Product.findById(created._id);
        expect(inDb?.price).toBe(10);
    });

    it("rejects attributes the schema refuses", async () => {
        const attrs = await attributes({ price: -5 });
        await expect(productRepository.create(attrs)).rejects.toThrow();
        expect(await Product.countDocuments({})).toBe(0);
    });
});

describe("productRepository.findById", () => {
    it("returns the product with its category name", async () => {
        const created = await productRepository.create(await attributes());
        const found = await productRepository.findById(String(created._id));

        expect(found?.name).toBe("Margherita");
        expect(found?.category).toMatchObject({ name: expect.any(String) });
    });

    it("returns null when nothing matches", async () => {
        expect(await productRepository.findById(String(new Types.ObjectId()))).toBeNull();
    });

    it("returns a plain object, not a hydrated document", async () => {
        const created = await productRepository.create(await attributes());
        const found = await productRepository.findById(String(created._id));

        expect(found).not.toHaveProperty("save");
        expect(found).not.toHaveProperty("$__");
    });
});

describe("productRepository.findPage", () => {
    const seed = async (count: number, overrides: Record<string, unknown> = {}) => {
        const category = await makeCategory();
        for (let i = 0; i < count; i += 1) {
            await Product.create({
                name: `P${String(i).padStart(2, "0")}`,
                description: "seeded",
                price: i + 1,
                quantity: i,
                available: i % 2 === 0,
                category: category._id,
                image: { url: "u", id: `i${i}` },
                createdBy: new Types.ObjectId(),
                branchId: new Types.ObjectId(),
                ...overrides,
            });
        }
        return category;
    };

    it("returns the requested window and a total for the whole filter", async () => {
        await seed(7);
        const page = await productRepository.findPage(query({ page: 2, limit: 3 }));

        expect(page.items).toHaveLength(3);
        expect(page.meta).toMatchObject({ page: 2, limit: 3, total: 7, totalPages: 3 });
    });

    it("returns an empty page past the end without failing", async () => {
        await seed(2);
        const page = await productRepository.findPage(query({ page: 9, limit: 10 }));

        expect(page.items).toEqual([]);
        expect(page.meta).toMatchObject({ total: 2, totalPages: 1, hasNextPage: false });
    });

    it("sorts ascending and descending on the requested field", async () => {
        await seed(4);

        const asc = await productRepository.findPage(query({ sort: { field: "price", direction: "asc" } }));
        expect(asc.items.map((p) => p.price)).toEqual([1, 2, 3, 4]);

        const desc = await productRepository.findPage(query({ sort: { field: "price", direction: "desc" } }));
        expect(desc.items.map((p) => p.price)).toEqual([4, 3, 2, 1]);
    });

    it("filters by availability, and the total reflects the filter", async () => {
        await seed(6); // 3 available, 3 not

        const page = await productRepository.findPage(query({ available: true }));
        expect(page.items).toHaveLength(3);
        expect(page.meta.total).toBe(3);
        expect(page.items.every((p) => p.available)).toBe(true);
    });

    it("filters by category", async () => {
        const first = await seed(2);
        await seed(3);

        const page = await productRepository.findPage(query({ category: String(first._id) }));
        expect(page.meta.total).toBe(2);
    });

    it("populates the category on every item", async () => {
        await seed(2);
        const page = await productRepository.findPage(query());
        expect(page.items.every((p) => typeof p.category === "object" && p.category !== null)).toBe(true);
    });
});

describe("productRepository.updateById", () => {
    it("applies only the supplied fields and returns the new state", async () => {
        const created = await productRepository.create(await attributes());
        const updated = await productRepository.updateById(String(created._id), { price: 42 });

        expect(updated?.price).toBe(42);
        expect(updated?.name).toBe("Margherita");
    });

    it("returns null for a product that does not exist", async () => {
        expect(await productRepository.updateById(String(new Types.ObjectId()), { price: 1 })).toBeNull();
    });

    it("enforces schema validators on update", async () => {
        const created = await productRepository.create(await attributes());
        await expect(productRepository.updateById(String(created._id), { quantity: -3 })).rejects.toThrow();
        expect((await Product.findById(created._id))?.quantity).toBe(5);
    });
});

describe("productRepository.deleteById", () => {
    it("removes the product and returns what was removed", async () => {
        const created = await productRepository.create(await attributes());
        const deleted = await productRepository.deleteById(String(created._id));

        expect(deleted?.image.id).toBe("x");
        expect(await Product.countDocuments({})).toBe(0);
    });

    it("returns null when there was nothing to delete", async () => {
        expect(await productRepository.deleteById(String(new Types.ObjectId()))).toBeNull();
    });
});
