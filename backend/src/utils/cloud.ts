import { v2 as cloudinary, UploadApiOptions, UploadApiResponse } from "cloudinary";
import { env } from "../config/env";

cloudinary.config({
    cloud_name: env.CLOUD_NAME,
    api_key: env.API_KEY,
    api_secret: env.API_SECRET,
    secure: true,
});

export interface StoredImage {
    url: string;
    id: string;
}

/**
 * BUG-08: the routers use multer's default memory storage, so `req.file.path` is
 * always undefined and `cloudinary.uploader.upload(req.file.path)` could never
 * work. Memory storage is the right choice here (no writable disk needed, no
 * orphaned temp files), so the upload goes through `upload_stream` and the
 * in-memory buffer instead.
 */
export const uploadImage = (buffer: Buffer, folder: string): Promise<StoredImage> => {
    const options: UploadApiOptions = {
        folder: `${env.FOLDER_CLOUD_NAME}/${folder}`,
        resource_type: "image",
        unique_filename: true,
        /**
         * Contains a bug in the SDK, at the boundary where it belongs.
         *
         * `upload_stream` routes through the library's `call_api`, which builds a
         * deferred promise, then returns the *stream* and never returns that
         * promise (cloudinary 2.7.0, lib/uploader.js: `if (isObject(result))
         * return result;` short-circuits before `return deferred.promise`). On a
         * failed upload it still rejects the promise nobody can reach - so the
         * callback below reports the error correctly AND a rejection floats away
         * with no possible handler, killing the process under Node's default
         * policy. Verified against a real 403: 1 floated rejection without this
         * flag, 0 with it, identical callback error either way.
         *
         * `disable_promises` is the SDK's own supported option (it is in its
         * published types) and it only skips settling a promise that is already
         * unreachable on this path, so nothing is lost - the callback is still
         * the sole channel. This is preferred over downgrading the process-wide
         * `unhandledRejection` policy in server.ts, which would have masked
         * genuine unhandled rejections everywhere else in the app.
         */
        disable_promises: true,
    };

    return new Promise<StoredImage>((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(options, (error, result?: UploadApiResponse) => {
            if (error || !result) return reject(error ?? new Error("Cloudinary upload failed"));
            return resolve({ url: result.secure_url, id: result.public_id });
        });
        stream.end(buffer);
    });
};

/** Best-effort removal of a previously uploaded asset. Never throws. */
export const destroyImage = async (publicId?: string): Promise<void> => {
    if (!publicId) return;
    try {
        await cloudinary.uploader.destroy(publicId);
    } catch {
        // A stale remote asset must not fail the user's request.
    }
};

export default cloudinary;
