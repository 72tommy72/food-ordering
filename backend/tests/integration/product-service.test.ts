import { Types } from "mongoose";
import * as productService from "../../src/modules/Product/product.service";
import { productRepository } from "../../src/modules/Product/product.repository";
import { Product } from "../../src/modules/Product/product.model";
import { AppError } from "../../src/common/errors/app-error";
import { ImageUpload } from "../../src/modules/Product/product.types";
import { makeBranch, makeCategory, makeProduct } from "../helpers/factories";
import { Actor } from "../../src/common/types/actor";
import { uploadImage, destroyImage } from "../../src/utils/cloud";

jest.mock("../../src/utils/cloud", () => ({
    uploadImage: jest.fn(),
    destroyImage: jest.fn(),
}));

const mockedUpload = uploadImage as jest.MockedFunction<typeof uploadImage>;
const mockedDestroy = destroyImage as jest.MockedFunction<typeof destroyImage>;

const image: ImageUpload = { buffer: Buffer.from("fake"), mimetype: "image/png", size: 4 };

beforeEach(() => {
    let n = 0;
    mockedUpload.mockImplementation(async () => {
        n += 1;
        return { url: `https://cdn/new${n}.png`, id: `new${n}` };
    });
    mockedDestroy.mockResolvedValue(undefined);
});

const ADMIN: Actor = { id: String(new Types.ObjectId()), role: "admin" };

const input = async () => ({
    branchId: String((await makeBranch())._id),
    name: "Focaccia",
    description: "rosemary and salt",
    price: 7,
    quantity: 4,
    category: String((await makeCategory())._id),
});

/**
 * Service tests cover the rules that are awkward to provoke over HTTP - defaults,
 * ordering of side effects, and the races between reading and writing. They
 * assert outcomes (what was stored, what was cleaned up), not which functions
 * were called.
 */

describe("createProduct - business rules", () => {
    it("defaults `available` to true when the caller omits it", async () => {
        const created = await productService.createProduct(ADMIN, await input(), image);
        expect(created.available).toBe(true);
    });

    it("honours `available: false` when the caller sets it", async () => {
        const created = await productService.createProduct(ADMIN, { ...(await input()), available: false }, image);
        expect(created.available).toBe(false);
    });

    it("requires an image and does not write anything without one", async () => {
        await expect(
            productService.createProduct(ADMIN, await input(), undefined)
        ).rejects.toMatchObject({ statusCode: 400, code: "IMAGE_REQUIRED" });

        expect(await Product.countDocuments({})).toBe(0);
        expect(mockedUpload).not.toHaveBeenCalled();
    });

    it("stamps authorship from the caller, not from the payload", async () => {
        const created = await productService.createProduct(
            ADMIN,
            { ...(await input()), createdBy: String(new Types.ObjectId()) } as never,
            image
        );
        expect(created.createdBy).toBe(ADMIN.id);
    });
});

describe("updateProduct - ordering of side effects", () => {
    it("uploads, writes, then removes the old asset - in that order", async () => {
        const product = await makeProduct();
        const order: string[] = [];
        mockedUpload.mockImplementationOnce(async () => {
            order.push("upload");
            return { url: "https://cdn/new.png", id: "new" };
        });
        mockedDestroy.mockImplementationOnce(async () => {
            order.push("destroy-old");
        });

        const updated = await productService.updateProduct(ADMIN, String(product._id), { name: "Fresh" }, image);
        order.push("returned");

        expect(updated.image.id).toBe("new");
        expect(order).toEqual(["upload", "destroy-old", "returned"]);
        expect(mockedDestroy).toHaveBeenCalledWith(product.image.id);
    });

    it("keeps the existing image when no new one is supplied", async () => {
        const product = await makeProduct();
        const updated = await productService.updateProduct(ADMIN, String(product._id), { price: 99 });

        expect(updated.image.id).toBe(product.image.id);
        expect(mockedUpload).not.toHaveBeenCalled();
        expect(mockedDestroy).not.toHaveBeenCalled();
    });

    it("rejects a missing product before touching the image store", async () => {
        await expect(
            productService.updateProduct(ADMIN, String(new Types.ObjectId()), { name: "Ghost" }, image)
        ).rejects.toBeInstanceOf(AppError);

        expect(mockedUpload).not.toHaveBeenCalled();
    });

    it("cleans up the new asset if the product disappears mid-update", async () => {
        const product = await makeProduct();
        // The row exists at the read and is gone by the write - the real race.
        const write = jest.spyOn(productRepository, "updateById").mockResolvedValueOnce(null);

        await expect(
            productService.updateProduct(ADMIN, String(product._id), { name: "Vanishing" }, image)
        ).rejects.toMatchObject({ statusCode: 404, code: "PRODUCT_NOT_FOUND" });

        expect(mockedUpload).toHaveBeenCalledTimes(1);
        expect(mockedDestroy).toHaveBeenCalledWith("new1");
        write.mockRestore();
    });

    it("cleans up the new asset if the write throws", async () => {
        const product = await makeProduct();
        const write = jest
            .spyOn(productRepository, "updateById")
            .mockRejectedValueOnce(new Error("write failed"));

        await expect(
            productService.updateProduct(ADMIN, String(product._id), { name: "Boom" }, image)
        ).rejects.toThrow("write failed");

        expect(mockedDestroy).toHaveBeenCalledWith("new1");
        write.mockRestore();
    });

    /**
     * The gap the final review found. Every other update test pairs the image
     * with a field, so none of them noticed that a new image on its own was
     * rejected before it ever reached this function.
     */
    it("accepts a new image as the only change", async () => {
        const product = await makeProduct();

        const updated = await productService.updateProduct(ADMIN, String(product._id), {}, image);

        expect(updated.image).toEqual({ url: "https://cdn/new1.png", id: "new1" });
        expect(updated.name).toBe(product.name);
        expect(mockedDestroy).toHaveBeenCalledWith(product.image.id);
    });

    it("refuses an update that asks for nothing, without reading or uploading", async () => {
        const product = await makeProduct();
        const read = jest.spyOn(productRepository, "findById");

        await expect(productService.updateProduct(ADMIN, String(product._id), {})).rejects.toMatchObject({
            statusCode: 422,
            code: "VALIDATION_ERROR",
        });

        expect(read).not.toHaveBeenCalled();
        expect(mockedUpload).not.toHaveBeenCalled();
        read.mockRestore();
    });
});

describe("deleteProduct", () => {
    it("removes the row and then the asset", async () => {
        const product = await makeProduct();
        await productService.deleteProduct(ADMIN, String(product._id));

        expect(await Product.findById(product._id)).toBeNull();
        expect(mockedDestroy).toHaveBeenCalledWith(product.image.id);
    });

    it("does not swallow a missing product", async () => {
        await expect(productService.deleteProduct(ADMIN, String(new Types.ObjectId()))).rejects.toMatchObject({
            statusCode: 404,
        });
        expect(mockedDestroy).not.toHaveBeenCalled();
    });

    // The service does not wrap `destroyImage`, because that helper is contracted
    // never to throw. That contract is pinned by tests/unit/cloud-contract.test.ts;
    // if it is ever broken, this service has to become defensive.
});

describe("listProducts", () => {
    it("returns mapped items plus meta", async () => {
        await makeProduct({ name: "A" });
        await makeProduct({ name: "B" });

        const page = await productService.listProducts({
            page: 1,
            limit: 1,
            sort: { field: "name", direction: "asc" },
        });

        expect(page.items).toHaveLength(1);
        expect(page.items[0].name).toBe("A");
        expect(page.items[0]).not.toHaveProperty("__v");
        expect(page.meta).toMatchObject({ total: 2, totalPages: 2, hasNextPage: true });
    });
});
