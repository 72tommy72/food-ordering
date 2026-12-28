/**
 * Guards the fix that let `server.ts` keep the safe, Node-default policy of
 * treating an unhandled rejection as fatal.
 *
 * The Cloudinary SDK's `upload_stream` path builds an internal promise, returns
 * the stream instead of that promise, and then rejects it anyway when the upload
 * fails. Nothing outside the library can attach a handler to it, so every failed
 * image upload floated a rejection - which killed the whole API once
 * `unhandledRejection` was fatal. `utils/cloud.ts` contains this by passing the
 * SDK's own `disable_promises` option.
 *
 * `cloud-contract.test.ts` mocks the entire `cloudinary` module and is therefore
 * structurally unable to catch this: the bug lives inside the library's response
 * handling. Here only the HTTP transport is faked, so the SDK's real `call_api`,
 * `handle_response` and deferred logic all execute.
 */
import { EventEmitter } from "events";
import { Writable } from "stream";

/** The transport is the only thing replaced - the failure lives above it. */
jest.mock("https", () => {
    const actual = jest.requireActual("https");
    return {
        ...actual,
        request: (_options: unknown, onResponse: (res: EventEmitter & { statusCode: number }) => void) => {
            const req = new Writable({ write(_c, _e, cb) { cb(); } }) as Writable & {
                setTimeout: (ms: number, cb: () => void) => void;
                abort: () => void;
            };
            req.setTimeout = () => undefined;
            req.abort = () => undefined;
            // 403 is what an unreachable/unauthorised image store actually answers,
            // and it lands in the SDK branch that rejects the unreachable promise.
            setImmediate(() => {
                const res = Object.assign(new EventEmitter(), { statusCode: 403 });
                onResponse(res);
            });
            return req;
        },
    };
});

import { v2 as cloudinary } from "cloudinary";
import { uploadImage } from "../../src/utils/cloud";

const floated: unknown[] = [];
const record = (reason: unknown) => {
    floated.push(reason);
};

/**
 * Jest installs its own `unhandledRejection` listener and fails the run on one,
 * so for the duration of these two tests the process listeners are swapped for a
 * recorder and restored afterwards.
 */
let saved: NodeJS.UnhandledRejectionListener[] = [];

beforeEach(() => {
    floated.length = 0;
    saved = process.listeners("unhandledRejection");
    process.removeAllListeners("unhandledRejection");
    process.on("unhandledRejection", record);
});

afterEach(() => {
    process.removeListener("unhandledRejection", record);
    saved.forEach((listener) => process.on("unhandledRejection", listener));
});

/** An unhandled rejection is reported a tick after the rejection, not synchronously. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 60));

describe("the Cloudinary upload boundary", () => {
    it("surfaces the failure to the caller and floats nothing", async () => {
        await expect(uploadImage(Buffer.from("bytes"), "products/images")).rejects.toMatchObject({
            http_code: 403,
        });

        await settle();
        expect(floated).toEqual([]);
    });

    /**
     * Not decoration: without this the test above would also pass if the SDK had
     * simply stopped floating rejections, or if this harness could not observe
     * one. It reproduces the original bug through the same fake transport, so a
     * green result above is known to mean the fix is doing the work.
     */
    it("still floats one without the flag, proving the check above is not vacuous", async () => {
        await new Promise<void>((resolve) => {
            const stream = cloudinary.uploader.upload_stream(
                { folder: "probe", resource_type: "image" },
                () => resolve()
            );
            stream.end(Buffer.from("bytes"));
        });

        await settle();
        expect(floated).toHaveLength(1);
        expect(floated[0]).toMatchObject({ http_code: 403 });
    });
});
