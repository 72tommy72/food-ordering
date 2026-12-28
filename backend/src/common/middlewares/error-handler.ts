import { NextFunction, Request, Response } from "express";
import mongoose from "mongoose";
import { JsonWebTokenError, TokenExpiredError } from "jsonwebtoken";
import { MulterError } from "multer";
import { AppError } from "../errors/app-error";
import { env, isProduction } from "../../config/env";
import logger from "../../utils/logger";
import { MAX_FILE_SIZE } from "../../utils/multer";

export interface ErrorBody {
    success: false;
    error: { message: string; code: string; details?: unknown };
    stack?: string;
}

/** Maps any thrown value onto an HTTP status + stable machine-readable code. */
function normalize(err: unknown): { status: number; code: string; message: string; details?: unknown } {
    if (err instanceof AppError) {
        return { status: err.statusCode, code: err.code, message: err.message, details: err.details };
    }

    // Mongoose: bad ObjectId / uncastable value
    if (err instanceof mongoose.Error.CastError) {
        return { status: 400, code: "INVALID_ID", message: `Invalid value for "${err.path}"` };
    }

    // A value that reached `new Types.ObjectId(...)` without being a valid id.
    // Every route validates its ids first; this is the safety net, and it must
    // answer as a client error rather than a crash.
    if ((err as { name?: string })?.name === "BSONError") {
        return { status: 400, code: "INVALID_ID", message: "Invalid identifier" };
    }

    // Optimistic concurrency: two writers raced on the same document. Nothing
    // is broken and a retry is expected to succeed, so it is a conflict, not a 500.
    if (err instanceof mongoose.Error.VersionError) {
        return {
            status: 409,
            code: "CONCURRENT_MODIFICATION",
            message: "This record was changed by another request. Please try again.",
        };
    }

    // Mongoose: schema validation
    if (err instanceof mongoose.Error.ValidationError) {
        return {
            status: 422,
            code: "VALIDATION_ERROR",
            message: "Validation failed",
            details: Object.values(err.errors).map((e) => ({ field: e.path, message: e.message })),
        };
    }

    // MongoDB: duplicate key on a unique index
    const anyErr = err as { code?: number; keyValue?: Record<string, unknown> };
    if (anyErr && anyErr.code === 11000) {
        const field = Object.keys(anyErr.keyValue ?? {})[0] ?? "field";
        return { status: 409, code: "DUPLICATE_KEY", message: `${field} already exists` };
    }

    if (err instanceof TokenExpiredError) {
        return { status: 401, code: "TOKEN_EXPIRED", message: "Token expired" };
    }
    if (err instanceof JsonWebTokenError) {
        return { status: 401, code: "INVALID_TOKEN", message: "Invalid token" };
    }

    /**
     * Multer's own rejections. Without this branch every one of them fell through
     * to the 500 below, so an oversized image, a misnamed file field and a second
     * file on a single-file route all answered "Internal server error" - a client
     * mistake reported as a server fault, with nothing the caller could act on,
     * and logged at error level with a stack. The 415 for a disallowed MIME type
     * already worked, because that path throws an AppError from the file filter.
     */
    if (err instanceof MulterError) {
        if (err.code === "LIMIT_FILE_SIZE") {
            return {
                status: 413,
                code: "FILE_TOO_LARGE",
                message: `File is too large. Maximum size is ${Math.round(MAX_FILE_SIZE / (1024 * 1024))} MB`,
            };
        }
        return {
            status: 400,
            code: "UPLOAD_REJECTED",
            message: err.field ? `${err.message} ("${err.field}")` : err.message,
        };
    }

    // Payload larger than the configured body limit
    if ((err as { type?: string }).type === "entity.too.large") {
        return { status: 413, code: "PAYLOAD_TOO_LARGE", message: "Request body is too large" };
    }

    // Malformed JSON reaching express.json()
    if (err instanceof SyntaxError && "body" in (err as object)) {
        return { status: 400, code: "MALFORMED_JSON", message: "Request body is not valid JSON" };
    }

    return { status: 500, code: "INTERNAL_ERROR", message: "Internal server error" };
}

// `next` is required for Express to recognise this as an error handler.
export const errorHandler = (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    const { status, code, message, details } = normalize(err);

    if (status >= 500) {
        logger.error(`${req.method} ${req.originalUrl} -> ${status} ${code}`, {
            message: (err as Error)?.message,
            stack: (err as Error)?.stack,
        });
    } else {
        // Client errors are routine traffic, not incidents: `info`, so they reach
        // stdout but never the persisted warn+ log. Logging them at `warn` let any
        // anonymous caller turn 401s into database writes.
        logger.info(`${req.method} ${req.originalUrl} -> ${status} ${code}: ${message}`);
    }

    const body: ErrorBody = { success: false, error: { message, code } };
    if (details !== undefined) body.error.details = details;
    if (!isProduction && env.NODE_ENV !== "test") body.stack = (err as Error)?.stack;

    res.status(status).json(body);
};

export const notFoundHandler = (req: Request, _res: Response, next: NextFunction): void => {
    next(new AppError(`Route ${req.method} ${req.originalUrl} not found`, 404, "ROUTE_NOT_FOUND"));
};

export default errorHandler;
