import multer, { memoryStorage } from "multer";
import { AppError } from "../common/errors/app-error";

export const filterObject = {
    image: ["image/png", "image/jpg", "image/jpeg", "image/webp"],
};

export type FileType = keyof typeof filterObject;

/** Exported so the error handler can name the limit when multer enforces it. */
export const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

/**
 * Memory storage, so the buffer can be streamed straight to Cloudinary.
 *
 * Two fixes over the previous version:
 *  - the old fileFilter called `cb(null, false)` for a rejected type and then
 *    fell through to `cb(null, true)`, accepting the file anyway;
 *  - a rejected file was dropped silently, leaving the handler to report
 *    "Image is required"; it now surfaces a 415 with the real reason.
 */
export const fileUpload = ({ filetype = "image", maxFiles = 1 }: { filetype?: FileType; maxFiles?: number } = {}) => {
    const allowed = filterObject[filetype];

    return multer({
        storage: memoryStorage(),
        // `fields`/`parts` bound the multipart parser itself, not just the files:
        // a form with thousands of tiny fields is refused before it is parsed.
        limits: { fileSize: MAX_FILE_SIZE, files: maxFiles, fields: 30, parts: 30 + maxFiles },
        fileFilter: (_req, file, cb) => {
            if (!allowed.includes(file.mimetype)) {
                return cb(
                    new AppError(
                        `Unsupported file type "${file.mimetype}". Allowed: ${allowed.join(", ")}`,
                        415,
                        "UNSUPPORTED_MEDIA_TYPE"
                    )
                );
            }
            return cb(null, true);
        },
    });
};

export default fileUpload;
