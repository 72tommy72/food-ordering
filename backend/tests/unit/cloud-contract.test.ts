/**
 * Pins the guarantee the Product service relies on: cleaning up an asset is
 * best-effort, so `destroyImage` swallows storage failures instead of turning a
 * completed delete into a 500. The Cloudinary SDK is mocked, so nothing here
 * touches the network.
 */
jest.mock("cloudinary", () => ({
    v2: {
        config: jest.fn(),
        uploader: {
            destroy: jest.fn(),
            upload_stream: jest.fn(),
        },
    },
}));

import { v2 as cloudinary } from "cloudinary";
import { destroyImage, uploadImage } from "../../src/utils/cloud";

const destroy = cloudinary.uploader.destroy as jest.Mock;
const uploadStream = cloudinary.uploader.upload_stream as jest.Mock;

describe("destroyImage is best-effort", () => {
    it("resolves even when the storage call rejects", async () => {
        destroy.mockRejectedValueOnce(new Error("cloud down"));
        await expect(destroyImage("some-public-id")).resolves.toBeUndefined();
    });

    it("does not call the storage at all without an id", async () => {
        await destroyImage(undefined);
        expect(destroy).not.toHaveBeenCalled();
    });
});

describe("uploadImage surfaces failures", () => {
    it("rejects when the storage stream reports an error, so the caller can compensate", async () => {
        uploadStream.mockImplementationOnce((_opts: unknown, cb: (e: Error | null) => void) => ({
            end: () => cb(new Error("upload failed")),
        }));

        await expect(uploadImage(Buffer.from("x"), "products/images")).rejects.toThrow("upload failed");
    });

    it("returns the stored url and public id on success", async () => {
        uploadStream.mockImplementationOnce(
            (_opts: unknown, cb: (e: null, r: { secure_url: string; public_id: string }) => void) => ({
                end: () => cb(null, { secure_url: "https://cdn/x.png", public_id: "pid" }),
            })
        );

        await expect(uploadImage(Buffer.from("x"), "products/images")).resolves.toEqual({
            url: "https://cdn/x.png",
            id: "pid",
        });
    });
});
