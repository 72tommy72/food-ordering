/**
 * Audit L-1: login used to skip bcrypt entirely for an unknown email, so the
 * response time (2 ms vs 80 ms at cost 10) told an attacker which addresses
 * were registered. Both paths must now do one bcrypt comparison.
 *
 * bcryptjs exports are not re-definable, so the module is wrapped here - with
 * the real implementation underneath - rather than spied on.
 */
jest.mock("bcryptjs", () => {
    const actual = jest.requireActual("bcryptjs");
    const compare = jest.fn((...args: unknown[]) => actual.compare(...args));
    const wrapped = { ...actual, compare };
    return { __esModule: true, ...wrapped, default: wrapped };
});

import bcrypt from "bcryptjs";
import request from "supertest";
import app from "../../src/app";
import { makeUser } from "../helpers/factories";

const compare = bcrypt.compare as unknown as jest.Mock;

describe("login does the same bcrypt work whether or not the email exists", () => {
    beforeEach(() => compare.mockClear());

    it("compares once for an unknown email", async () => {
        const res = await request(app).post("/auth/login").send({ email: "nobody-here@example.com", password: "Whatever1" });
        expect(res.status).toBe(401);
        expect(compare).toHaveBeenCalledTimes(1);
    });

    it("compares once for a known email with a wrong password", async () => {
        const user = await makeUser();
        const res = await request(app).post("/auth/login").send({ email: user.email, password: "Whatever1" });
        expect(res.status).toBe(401);
        expect(compare).toHaveBeenCalledTimes(1);
    });

    it("answers both with the same status, code and message", async () => {
        const user = await makeUser();
        const unknown = await request(app).post("/auth/login").send({ email: "nobody-here@example.com", password: "Whatever1" });
        const wrong = await request(app).post("/auth/login").send({ email: user.email, password: "Whatever1" });
        expect(unknown.body).toEqual(wrong.body);
    });
});
