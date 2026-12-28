import { NextFunction, Request, RequestHandler, Response } from "express";

/**
 * Wraps an async route handler so a rejected promise reaches the central error
 * handler instead of hanging the request.
 */
export const catchError = (
    handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
): RequestHandler => {
    return (req, res, next) => {
        handler(req, res, next).catch(next);
    };
};

/** Preferred name going forward; `catchError` stays as an alias for existing imports. */
export const asyncHandler = catchError;

export default catchError;
