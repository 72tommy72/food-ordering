import { Types } from "mongoose";
import * as categoryService from "../../src/modules/Category/category.service";
import { categoryRepository } from "../../src/modules/Category/category.repository";
import { Category } from "../../src/modules/Category/category.model";
import { AppError } from "../../src/common/errors/app-error";
import { ImageUpload } from "../../src/modules/Category/category.types";
import { makeCategory } from "../helpers/factories";
import { uploadImage, destroyImage } from "../../src/utils/cloud";

jest.mock("../../src/utils/cloud", () => ({
    uploadImage: jest.fn(),
    destroyImage: jest.fn(),
}));

const mockedUpload = uploadImage as jest.MockedFunction<typeof uploadImage>;
const mockedDestroy = destroyImage as jest.MockedFunction<typeof destroyImage>;

const image: ImageUpload = { buffer: Buffer.from("bytes"), mimetype: "image/png", size: 5 };
const owner = () => String(new Types.ObjectId());

beforeEach(() => {
    let n = 0;
    mockedUpload.mockImplementation(async () => {
        n += 1;
        return { url: `https://cdn/new${n}.png`, id: `new${n}` };
    });
    mockedDestroy.mockResolvedValue(undefined);
});

describe("createCategory", () => {
    it("uploads to the categories folder and stores the result", async () => {
        const created = await categoryService.createCategory({ name: "Pizzas" }, image, owner());

        expect(created.name).toBe("Pizzas");
        expect(created.image).toEqual({ url: "https://cdn/new1.png", id: "new1" });
        expect(mockedUpload).toHaveBeenCalledWith(expect.any(Buffer), "categories/images");
    });

    it("requires an image and touches nothing without one", async () => {
        await expect(categoryService.createCategory({ name: "NoImg" }, undefined, owner())).rejects.toMatchObject(
            { statusCode: 400, code: "IMAGE_REQUIRED" }
        );
        expect(mockedUpload).not.toHaveBeenCalled();
        expect(await Category.countDocuments({})).toBe(0);
    });

    it("stamps authorship from the caller", async () => {
        const admin = owner();
        const created = await categoryService.createCategory({ name: "Owned" }, image, admin);
        expect(created.createdBy).toBe(admin);
    });

    it("rolls the upload back when the name is already taken", async () => {
        await makeCategory("Taken");

        await expect(
            categoryService.createCategory({ name: "Taken" }, image, owner())
        ).rejects.toMatchObject({ code: 11000 });

        expect(mockedDestroy).toHaveBeenCalledWith("new1");
        expect(await Category.countDocuments({})).toBe(1);
    });
});

describe("updateCategory - image lifecycle", () => {
    it("uploads, writes, then removes the old asset, in that order", async () => {
        const category = await makeCategory("Before");
        const order: string[] = [];
        mockedUpload.mockImplementationOnce(async () => {
            order.push("upload");
            return { url: "https://cdn/n.png", id: "n" };
        });
        mockedDestroy.mockImplementationOnce(async () => {
            order.push("destroy-old");
        });

        const updated = await categoryService.updateCategory(String(category._id), { name: "After" }, image);
        order.push("returned");

        expect(updated).toMatchObject({ name: "After", image: { id: "n" } });
        expect(order).toEqual(["upload", "destroy-old", "returned"]);
        expect(mockedDestroy).toHaveBeenCalledWith(category.image?.id);
    });

    it("keeps the existing image when only the name changes", async () => {
        const category = await makeCategory("Rename");
        const updated = await categoryService.updateCategory(String(category._id), { name: "Renamed" });

        expect(updated.image?.id).toBe(category.image?.id);
        expect(mockedUpload).not.toHaveBeenCalled();
        expect(mockedDestroy).not.toHaveBeenCalled();
    });

    it("rejects a missing category before touching the image store", async () => {
        await expect(
            categoryService.updateCategory(String(new Types.ObjectId()), { name: "Ghost" }, image)
        ).rejects.toBeInstanceOf(AppError);
        expect(mockedUpload).not.toHaveBeenCalled();
    });

    /**
     * The bug this migration fixed. Before it, the replacement image was uploaded
     * and then the duplicate-name write failed, leaving the asset in the store
     * with nothing referencing it.
     */
    it("rolls the NEW upload back when the write fails on a duplicate name", async () => {
        await makeCategory("Taken");
        const other = await makeCategory("Other");

        await expect(
            categoryService.updateCategory(String(other._id), { name: "Taken" }, image)
        ).rejects.toMatchObject({ code: 11000 });

        expect(mockedUpload).toHaveBeenCalledTimes(1);
        expect(mockedDestroy).toHaveBeenCalledWith("new1");
        // and the old asset is untouched, because the category still points at it
        expect(mockedDestroy).not.toHaveBeenCalledWith(other.image?.id);
        expect((await Category.findById(other._id))?.image?.id).toBe(other.image?.id);
    });

    it("rolls the new upload back when the category disappears mid-update", async () => {
        const category = await makeCategory("Vanishing");
        const write = jest.spyOn(categoryRepository, "updateById").mockResolvedValueOnce(null);

        await expect(
            categoryService.updateCategory(String(category._id), { name: "X" }, image)
        ).rejects.toMatchObject({ statusCode: 404, code: "CATEGORY_NOT_FOUND" });

        expect(mockedDestroy).toHaveBeenCalledWith("new1");
        write.mockRestore();
    });
});

describe("deleteCategory", () => {
    it("removes the row and then the asset", async () => {
        const category = await makeCategory("Doomed");
        await categoryService.deleteCategory(String(category._id));

        expect(await Category.findById(category._id)).toBeNull();
        expect(mockedDestroy).toHaveBeenCalledWith(category.image?.id);
    });

    it("does not swallow a missing category", async () => {
        await expect(categoryService.deleteCategory(String(new Types.ObjectId()))).rejects.toMatchObject({
            statusCode: 404,
        });
        expect(mockedDestroy).not.toHaveBeenCalled();
    });
});

describe("listCategories", () => {
    it("returns every category mapped, with meta, when no paging is asked for", async () => {
        await makeCategory("A");
        await makeCategory("B");
        await makeCategory("C");

        const page = await categoryService.listCategories({ sort: { field: "name", direction: "asc" } });

        expect(page.items.map((c) => c.name)).toEqual(["A", "B", "C"]);
        expect(page.items[0]).not.toHaveProperty("__v");
        expect(page.meta).toMatchObject({ total: 3, totalPages: 1, hasNextPage: false });
    });

    it("windows the result when paging is asked for", async () => {
        await makeCategory("A");
        await makeCategory("B");
        await makeCategory("C");

        const page = await categoryService.listCategories({
            page: 2,
            limit: 2,
            sort: { field: "name", direction: "asc" },
        });

        expect(page.items.map((c) => c.name)).toEqual(["C"]);
        expect(page.meta).toMatchObject({ page: 2, limit: 2, total: 3, hasPrevPage: true });
    });
});
