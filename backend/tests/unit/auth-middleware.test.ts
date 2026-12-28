import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { isAuthentcated } from "../../src/middlewares/authentication.middleware";
import { AppError } from "../../src/common/errors/app-error";
import { env } from "../../src/config/env";

/** Runs the middleware and resolves with whatever it handed to next(). */
const run = (headers: Record<string, string | undefined>): Promise<unknown> =>
    new Promise((resolve) => {
        const req = { headers } as unknown as Request;
        isAuthentcated(req, {} as Response, ((err?: unknown) => resolve(err)) as NextFunction);
    });

describe("BUG-03 - token parsing never throws", () => {
    it("returns 401 (not a TypeError) when the header is missing", async () => {
        const err = await run({});
        expect(err).toBeInstanceOf(AppError);
        expect(err).not.toBeInstanceOf(TypeError);
        expect((err as AppError).statusCode).toBe(401);
        expect((err as AppError).code).toBe("TOKEN_MISSING");
    });

    it("returns 401 when the header has no Bearer prefix", async () => {
        const err = await run({ authorization: "abc.def.ghi" });
        expect((err as AppError).statusCode).toBe(401);
        expect((err as AppError).code).toBe("TOKEN_MALFORMED");
    });

    it("returns 401 when the prefix is present but the token is empty", async () => {
        const err = await run({ authorization: env.BEARER_TOKEN });
        expect((err as AppError).statusCode).toBe(401);
        expect((err as AppError).code).toBe("TOKEN_MALFORMED");
    });

    it("surfaces a malformed JWT as a JsonWebTokenError (mapped to 401)", async () => {
        const err = await run({ authorization: `${env.BEARER_TOKEN}not-a-jwt` });
        expect((err as Error).name).toBe("JsonWebTokenError");
    });

    it("surfaces an expired JWT as TokenExpiredError (mapped to 401)", async () => {
        const expired = jwt.sign({ userId: "x" }, env.JWT_SECRET, { expiresIn: -10 });
        const err = await run({ authorization: `${env.BEARER_TOKEN}${expired}` });
        expect((err as Error).name).toBe("TokenExpiredError");
    });
});
