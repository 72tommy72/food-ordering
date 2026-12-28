/**
 * The one error type services throw. Anything that reaches the central handler
 * without being an AppError is treated as an unexpected 500.
 */
export class AppError extends Error {
    public readonly statusCode: number;
    public readonly code: string;
    public readonly details?: unknown;
    /** Distinguishes errors we raised deliberately from genuine crashes. */
    public readonly isOperational = true;

    constructor(message: string, statusCode = 400, code = "BAD_REQUEST", details?: unknown) {
        super(message);
        this.name = "AppError";
        this.statusCode = statusCode;
        this.code = code;
        this.details = details;
        Error.captureStackTrace?.(this, AppError);
    }

    static badRequest(message: string, code = "BAD_REQUEST", details?: unknown) {
        return new AppError(message, 400, code, details);
    }
    static unauthorized(message = "Authentication required", code = "UNAUTHORIZED") {
        return new AppError(message, 401, code);
    }
    static forbidden(message = "You are not allowed to perform this action", code = "FORBIDDEN") {
        return new AppError(message, 403, code);
    }
    static notFound(message = "Resource not found", code = "NOT_FOUND") {
        return new AppError(message, 404, code);
    }
    static conflict(message: string, code = "CONFLICT") {
        return new AppError(message, 409, code);
    }
}

export default AppError;
