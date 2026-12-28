import { NextFunction, Request, Response } from "express";
import jwt, { JwtPayload } from "jsonwebtoken";
import { Token } from "../models/token.model";
import { IUser, User } from "../modules/Auth/auth.model";
import { catchError } from "../utils/catchError";
import { AppError } from "../common/errors/app-error";
import { env } from "../config/env";
import { sha256Hex } from "../common/security/hash";

/**
 * Authentication strategy for this API: **Bearer token in the Authorization header**.
 *
 * Why this and not the cookie the old code read:
 *  - the OpenAPI document already declares `bearerAuth` (http/bearer) as the only
 *    security scheme for every endpoint;
 *  - the BEARER_TOKEN env var exists purely to prefix that header;
 *  - login had no `res.cookie(...)` anywhere, so the cookie branch could never
 *    have been populated;
 *  - cookie auth would additionally require CSRF protection, which is outside
 *    the scope of this phase.
 *
 * The Token collection is kept: it is the revocation list, so logout and
 * password reset can invalidate a JWT before it expires on its own. It stores
 * the SHA-256 digest of each JWT, never the JWT, so the lookup below hashes the
 * presented token first.
 */
export const isAuthentcated = catchError(async (req: Request, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization;

    // BUG-03: was `if (!token && !token.startsWith(...))` - a missing token threw
    // a TypeError (surfacing as 500) instead of returning 401.
    if (!header || typeof header !== "string") {
        return next(AppError.unauthorized("Authorization header is required", "TOKEN_MISSING"));
    }
    if (!header.startsWith(env.BEARER_TOKEN)) {
        return next(
            AppError.unauthorized(`Authorization header must start with "${env.BEARER_TOKEN}"`, "TOKEN_MALFORMED")
        );
    }

    const token = header.slice(env.BEARER_TOKEN.length).trim();
    if (!token) {
        return next(AppError.unauthorized("Token is empty", "TOKEN_MALFORMED"));
    }

    req.user = await resolveSession(token);
    req.authToken = token;
    return next();
});

export const isAuthenticated = isAuthentcated;

/**
 * The account behind a session token, or an AppError saying why not. Shared by
 * the HTTP middleware above and the realtime handshake, so a socket is let in
 * on exactly the terms a request is.
 *
 * Throws JsonWebTokenError / TokenExpiredError for a bad or expired JWT (the
 * HTTP error handler maps those to 401).
 */
export async function resolveSession(token: string): Promise<IUser> {
    const decoded = jwt.verify(token, env.JWT_SECRET) as JwtPayload;

    // Revocation check: the JWT must still be an active session.
    const stored = await Token.findOne({ token: sha256Hex(token), isValid: true });
    if (!stored) throw AppError.unauthorized("Session expired, please log in again", "SESSION_REVOKED");

    const user = await User.findById(decoded.userId);
    // was `return (new Error(...))` without next() - the request hung forever
    if (!user || user.deletedAt) throw AppError.unauthorized("User no longer exists", "USER_NOT_FOUND");
    if (!user.isConfirmed) throw AppError.forbidden("Please activate your account first", "ACCOUNT_NOT_ACTIVATED");
    return user;
}
