import express, { Request, Response } from "express";
import request from "supertest";
import mongoose from "mongoose";
import { errorHandler, notFoundHandler } from "../../src/common/middlewares/error-handler";
import { AppError } from "../../src/common/errors/app-error";

const appWithError = (thrown: unknown) => {
    const app = express();
    app.get("/boom", (_req: Request, _res: Response, next) => next(thrown));
    app.use(notFoundHandler);
    app.use(errorHandler);
    return app;
};

describe("ERR-01 - errors no longer collapse to 500", () => {
    it("maps AppError to its own status and code", async () => {
        const res = await request(appWithError(AppError.notFound("Product not found", "PRODUCT_NOT_FOUND"))).get("/boom");
        expect(res.status).toBe(404);
        expect(res.body).toMatchObject({
            success: false,
            error: { message: "Product not found", code: "PRODUCT_NOT_FOUND" },
        });
    });

    it("maps a Mongoose CastError to 400", async () => {
        const err = new mongoose.Error.CastError("ObjectId", "abc", "_id");
        const res = await request(appWithError(err)).get("/boom");
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe("INVALID_ID");
    });

    it("maps a Mongoose ValidationError to 422 with field details", async () => {
        const err = new mongoose.Error.ValidationError();
        err.addError("price", new mongoose.Error.ValidatorError({ path: "price", message: "price is required" }));
        const res = await request(appWithError(err)).get("/boom");
        expect(res.status).toBe(422);
        expect(res.body.error.details).toEqual([{ field: "price", message: "price is required" }]);
    });

    it("maps a duplicate key error to 409", async () => {
        const res = await request(appWithError({ code: 11000, keyValue: { email: "a@b.com" } })).get("/boom");
        expect(res.status).toBe(409);
        expect(res.body.error).toMatchObject({ code: "DUPLICATE_KEY", message: "email already exists" });
    });

    it("maps JWT errors to 401", async () => {
        const { JsonWebTokenError, TokenExpiredError } = await import("jsonwebtoken");
        const bad = await request(appWithError(new JsonWebTokenError("jwt malformed"))).get("/boom");
        expect(bad.status).toBe(401);
        expect(bad.body.error.code).toBe("INVALID_TOKEN");

        const expired = await request(appWithError(new TokenExpiredError("jwt expired", new Date()))).get("/boom");
        expect(expired.status).toBe(401);
        expect(expired.body.error.code).toBe("TOKEN_EXPIRED");
    });

    it("keeps an unknown error at 500 without leaking its message", async () => {
        const res = await request(appWithError(new Error("connection string mongodb+srv://u:p@host"))).get("/boom");
        expect(res.status).toBe(500);
        expect(res.body.error.message).toBe("Internal server error");
        expect(JSON.stringify(res.body)).not.toContain("mongodb+srv");
    });

    it("answers an unknown route with 404, not 500", async () => {
        const res = await request(appWithError(new Error("unused"))).get("/nothing-here");
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe("ROUTE_NOT_FOUND");
    });
});
