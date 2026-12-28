import { Types } from "mongoose";
import { categoryRepository } from "../../src/modules/Category/category.repository";
import { Category } from "../../src/modules/Category/category.model";
import { ListCategoriesQuery } from "../../src/modules/Category/category.types";

/** Tested against a real database - its whole job is to produce correct queries. */

const query = (overrides: Partial<ListCategoriesQuery> = {}): ListCategoriesQuery => ({
    sort: { field: "createdAt", direction: "asc" },
    ...overrides,
});

const attributes = (overrides: Record<string, unknown> = {}) => ({
    name: `Cat-${new Types.ObjectId().toString().slice(-6)}`,
    image: { url: "https://cdn/c.png", id: "cimg" },
    createdBy: String(new Types.ObjectId()),
    ...overrides,
});

const seed = async (names: string[]) => {
    for (const name of names) {
        await Category.create({ name, image: { url: "u", id: `i-${name}` } });
    }
};

describe("categoryRepository.create", () => {
    it("persists the category and returns it as a plain record", async () => {
        const created = await categoryRepository.create(attributes({ name: "Pizzas" }));

        expect(created.name).toBe("Pizzas");
        expect(created).not.toHaveProperty("save");
        expect((await Category.findById(created._id))?.image?.id).toBe("cimg");
    });

    it("stores createdBy as an ObjectId, not the string it was given", async () => {
        const owner = new Types.ObjectId();
        const created = await categoryRepository.create(attributes({ createdBy: String(owner) }));

        const stored = await Category.findById(created._id);
        expect(stored?.createdBy).toBeInstanceOf(Types.ObjectId);
        expect(String(stored?.createdBy)).toBe(String(owner));
    });

    it("rejects a duplicate name with the driver's duplicate-key error", async () => {
        await categoryRepository.create(attributes({ name: "Unique" }));
        await expect(categoryRepository.create(attributes({ name: "Unique" }))).rejects.toMatchObject({
            code: 11000,
        });
        expect(await Category.countDocuments({})).toBe(1);
    });

    it("rejects attributes the schema refuses", async () => {
        await expect(categoryRepository.create(attributes({ name: "" }))).rejects.toThrow();
    });
});

describe("categoryRepository.findById", () => {
    it("returns the category", async () => {
        const created = await categoryRepository.create(attributes({ name: "Drinks" }));
        expect((await categoryRepository.findById(String(created._id)))?.name).toBe("Drinks");
    });

    it("returns null when nothing matches", async () => {
        expect(await categoryRepository.findById(String(new Types.ObjectId()))).toBeNull();
    });
});

describe("categoryRepository.findMany", () => {
    it("returns EVERY category when no paging is requested", async () => {
        await seed(["a", "b", "c", "d", "e"]);
        const page = await categoryRepository.findMany(query());

        expect(page.items).toHaveLength(5);
        expect(page.meta).toMatchObject({ page: 1, total: 5, totalPages: 1, hasNextPage: false });
    });

    it("returns an honest meta for an empty collection", async () => {
        const page = await categoryRepository.findMany(query());
        expect(page.items).toEqual([]);
        expect(page.meta).toMatchObject({ total: 0, totalPages: 0, hasNextPage: false });
    });

    it("applies a window only when paging is requested", async () => {
        await seed(["a", "b", "c", "d", "e"]);

        const paged = await categoryRepository.findMany(query({ page: 2, limit: 2 }));
        expect(paged.items).toHaveLength(2);
        expect(paged.meta).toMatchObject({ page: 2, limit: 2, total: 5, totalPages: 3, hasNextPage: true });
    });

    it("treats limit alone as a paging request", async () => {
        await seed(["a", "b", "c"]);
        const page = await categoryRepository.findMany(query({ limit: 2 }));
        expect(page.items).toHaveLength(2);
        expect(page.meta.total).toBe(3);
    });

    it("sorts by name in both directions", async () => {
        await seed(["Zaatar", "Apple", "Mango"]);

        const asc = await categoryRepository.findMany(query({ sort: { field: "name", direction: "asc" } }));
        expect(asc.items.map((c) => c.name)).toEqual(["Apple", "Mango", "Zaatar"]);

        const desc = await categoryRepository.findMany(query({ sort: { field: "name", direction: "desc" } }));
        expect(desc.items.map((c) => c.name)).toEqual(["Zaatar", "Mango", "Apple"]);
    });
});

describe("categoryRepository.updateById", () => {
    it("applies the supplied fields and returns the new state", async () => {
        const created = await categoryRepository.create(attributes({ name: "Old" }));
        const updated = await categoryRepository.updateById(String(created._id), { name: "New" });

        expect(updated?.name).toBe("New");
        expect(updated?.image?.id).toBe("cimg");
    });

    it("is a no-op that still returns the record when given nothing to change", async () => {
        const created = await categoryRepository.create(attributes({ name: "Same" }));
        const updated = await categoryRepository.updateById(String(created._id), {});
        expect(updated?.name).toBe("Same");
    });

    it("returns null for a category that does not exist", async () => {
        expect(await categoryRepository.updateById(String(new Types.ObjectId()), { name: "x" })).toBeNull();
    });

    it("surfaces a duplicate name as a duplicate-key error", async () => {
        await categoryRepository.create(attributes({ name: "Taken" }));
        const other = await categoryRepository.create(attributes({ name: "Other" }));

        await expect(
            categoryRepository.updateById(String(other._id), { name: "Taken" })
        ).rejects.toMatchObject({ code: 11000 });
        expect((await Category.findById(other._id))?.name).toBe("Other");
    });

    it("enforces schema validators on update", async () => {
        const created = await categoryRepository.create(attributes({ name: "Valid" }));
        await expect(categoryRepository.updateById(String(created._id), { name: "" })).rejects.toThrow();
    });
});

describe("categoryRepository.deleteById", () => {
    it("removes the row and returns what was removed", async () => {
        const created = await categoryRepository.create(attributes({ name: "Gone" }));
        const deleted = await categoryRepository.deleteById(String(created._id));

        expect(deleted?.image?.id).toBe("cimg");
        expect(await Category.countDocuments({})).toBe(0);
    });

    it("returns null when there was nothing to delete", async () => {
        expect(await categoryRepository.deleteById(String(new Types.ObjectId()))).toBeNull();
    });
});
