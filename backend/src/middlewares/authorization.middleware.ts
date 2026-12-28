import { NextFunction, Request, RequestHandler, Response } from "express";
import { UserRole } from "../modules/Auth/auth.model";
import { AppError } from "../common/errors/app-error";

/**
 * Role gate. Accepts a list, so a route can be opened to several roles without
 * stacking the middleware twice (SEC-06).
 * Existing call sites - isAuthorized("admin") - keep working unchanged.
 */
export const isAuthorized = (...roles: UserRole[]): RequestHandler => {
    return (req: Request, _res: Response, next: NextFunction) => {
        if (!req.user) {
            // Guards against the middleware being mounted without isAuthentcated in front of it.
            return next(AppError.unauthorized("Authentication required", "UNAUTHORIZED"));
        }
        if (!roles.includes(req.user.role)) {
            return next(AppError.forbidden("You are not allowed to access this resource", "FORBIDDEN"));
        }
        return next();
    };
};

export default isAuthorized;
