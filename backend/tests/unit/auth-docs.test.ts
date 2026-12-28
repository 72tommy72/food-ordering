import swaggerSpec from "../../src/utils/swagger";
import authRouter from "../../src/modules/Auth/auth.router";
import {
    activateSchema,
    forgetPasswordSchema,
    loginSchema,
    registerSchema,
    resetPasswordSchema,
} from "../../src/modules/Auth/auth.validation";

/**
 * The Auth paths were already right; everything inside them was not. These tests
 * compare the published document against the router that serves it and the
 * schemas that guard it, so a documented field the API does not accept fails
 * here rather than in somebody's client.
 */

type Operation = {
    security?: unknown[];
    parameters?: Array<{ name: string; schema: { example?: string } }>;
    requestBody?: { content: Record<string, { example?: Record<string, unknown> }> };
    responses: Record<string, { content?: Record<string, { example?: Record<string, unknown> }> }>;
};
const spec = swaggerSpec as { paths: Record<string, Record<string, Operation>> };

const routerOperations = (): string[] => {
    const stack = (authRouter as unknown as {
        stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }>;
    }).stack;
    return stack
        .filter((l) => l.route)
        .flatMap((l) =>
            Object.keys(l.route!.methods).map(
                (m) => `${m.toLowerCase()} /auth${l.route!.path === "/" ? "" : l.route!.path}`
            )
        )
        .sort();
};

const documentedOperations = (): string[] =>
    Object.keys(spec.paths)
        .filter((p) => p === "/auth" || p.startsWith("/auth/"))
        .flatMap((p) => Object.keys(spec.paths[p]).map((m) => `${m} ${p.replace(/\{(\w+)\}/g, ":$1")}`))
        .sort();

const body = (path: string, method: string) =>
    spec.paths[path][method].requestBody?.content["application/json"].example;

const example = (path: string, method: string, code: string) =>
    spec.paths[path][method].responses[code]?.content?.["application/json"].example;

describe("Auth documentation matches the mounted router", () => {
    it("documents every route the router serves, and no route it does not", () => {
        expect(documentedOperations()).toEqual(routerOperations());
    });

    it("declares the two protected routes as bearer-secured", () => {
        expect(spec.paths["/auth/me"].get.security).toEqual([{ bearerAuth: [] }]);
        expect(spec.paths["/auth"].get.security).toEqual([{ bearerAuth: [] }]);
    });

    /** The spec declares bearerAuth globally, so a public route has to clear it
     *  explicitly or Swagger UI presents it as needing a token. */
    it("clears the global bearer requirement on all five public routes", () => {
        expect(spec.paths["/auth/register"].post.security).toEqual([]);
        expect(spec.paths["/auth/confirm-email/{activationCode}"].get.security).toEqual([]);
        expect(spec.paths["/auth/login"].post.security).toEqual([]);
        expect(spec.paths["/auth/forget-password"].patch.security).toEqual([]);
        expect(spec.paths["/auth/reset-password"].patch.security).toEqual([]);
    });
});

describe("Auth documented request bodies are accepted by the real schemas", () => {
    it("the register example validates, and carries confirmPassword", () => {
        const example = body("/auth/register", "post")!;
        expect(registerSchema.validate(example).error).toBeUndefined();
        expect(example).toHaveProperty("userName");
        expect(example).toHaveProperty("confirmPassword");
        expect(example).not.toHaveProperty("name");
    });

    it("the login example validates", () => {
        expect(loginSchema.validate(body("/auth/login", "post")).error).toBeUndefined();
    });

    it("the forget-password example validates", () => {
        expect(forgetPasswordSchema.validate(body("/auth/forget-password", "patch")).error).toBeUndefined();
    });

    it("the reset-password example validates and uses the real field names", () => {
        const example = body("/auth/reset-password", "patch")!;
        expect(resetPasswordSchema.validate(example).error).toBeUndefined();
        expect(Object.keys(example).sort()).toEqual([
            "confirmPassword",
            "email",
            "forgetCode",
            "password",
        ]);
        expect(example).not.toHaveProperty("token");
        expect(example).not.toHaveProperty("newPassword");
    });

    it("the documented activation code is one the schema accepts", () => {
        const param = spec.paths["/auth/confirm-email/{activationCode}"].get.parameters![0];
        expect(param.name).toBe("activationCode");
        expect(activateSchema.validate({ activationCode: param.schema.example }).error).toBeUndefined();
    });

    it("documents the real password policy, not minLength 6", () => {
        const schema = (spec.paths["/auth/register"].post.requestBody as unknown as {
            content: Record<string, { schema: { properties: Record<string, { minLength?: number }> } }>;
        }).content["application/json"].schema;

        expect(schema.properties.password.minLength).toBe(8);
        expect(registerSchema.validate({ ...body("/auth/register", "post"), password: "short1A", confirmPassword: "short1A" }).error)
            .toBeDefined();
    });
});

describe("Auth documented statuses match what the endpoints answer", () => {
    it("register: 201 with the real message, plus 409, 422, 429 and 502", () => {
        expect(Object.keys(spec.paths["/auth/register"].post.responses).sort()).toEqual([
            "201",
            "409",
            "422",
            "429",
            "502",
        ]);
        expect(example("/auth/register", "post", "201")!.message).toBe(
            "Account created. Check your email to activate it."
        );
    });

    it("confirm-email: 200, 404 for a used code, 422 for a malformed one - never 400", () => {
        expect(Object.keys(spec.paths["/auth/confirm-email/{activationCode}"].get.responses).sort()).toEqual([
            "200",
            "404",
            "422",
        ]);
    });

    it("login: 200, 401, 403 not-activated, 422 and 429", () => {
        expect(Object.keys(spec.paths["/auth/login"].post.responses).sort()).toEqual([
            "200",
            "401",
            "403",
            "422",
            "429",
        ]);
    });

    it("forget-password documents no 404 - an unknown address gets the same 200", () => {
        const responses = Object.keys(spec.paths["/auth/forget-password"].patch.responses).sort();
        expect(responses).toEqual(["200", "422", "429", "502"]);
        expect(responses).not.toContain("404");
        expect(example("/auth/forget-password", "patch", "200")!.message).toBe(
            "If that email is registered, a reset code has been sent."
        );
    });

    it("reset-password: 200, 400 for the code, 422 and 429", () => {
        expect(Object.keys(spec.paths["/auth/reset-password"].patch.responses).sort()).toEqual([
            "200",
            "400",
            "422",
            "429",
        ]);
    });

    it("the protected routes document 401 and 403", () => {
        expect(Object.keys(spec.paths["/auth/me"].get.responses).sort()).toEqual(["200", "401", "403"]);
        expect(Object.keys(spec.paths["/auth"].get.responses).sort()).toEqual(["200", "401", "403"]);
    });
});

describe("Auth documented responses match the real envelopes", () => {
    it("register answers success + message + user", () => {
        expect(Object.keys(example("/auth/register", "post", "201")!).sort()).toEqual([
            "message",
            "success",
            "user",
        ]);
    });

    it("login answers success + message + token + user", () => {
        expect(Object.keys(example("/auth/login", "post", "200")!).sort()).toEqual([
            "message",
            "success",
            "token",
            "user",
        ]);
    });

    it("/auth/me answers success + user", () => {
        expect(Object.keys(example("/auth/me", "get", "200")!).sort()).toEqual(["success", "user"]);
    });

    it("logout answers success + message", () => {
        expect(example("/auth", "get", "200")).toEqual({ success: true, message: "Logged out successfully" });
    });

    it("the documented user carries only the public projection", () => {
        const user = example("/auth/me", "get", "200")!.user as Record<string, unknown>;
        expect(Object.keys(user).sort()).toEqual([
            "_id",
            "createdAt",
            "email",
            "hasPassword",
            "isConfirmed",
            "language",
            "linkedAccounts",
            "phoneVerified",
            "role",
            "smsNotifications",
            "userName",
        ]);
    });

    it("no Auth documentation mentions a secret field or a stale contract", () => {
        const authPaths = JSON.stringify(
            Object.fromEntries(Object.entries(spec.paths).filter(([p]) => p.startsWith("/auth")))
        );

        expect(authPaths).not.toContain('"__v"');
        expect(authPaths).not.toContain('"activationCode":"');
        expect(authPaths).not.toContain('"newPassword"');
        expect(authPaths).not.toContain('"data"');
        // the only "password" keys are the request fields, never a response one
        expect(JSON.stringify(example("/auth/register", "post", "201"))).not.toContain("password");
        expect(JSON.stringify(example("/auth/login", "post", "200")!.user)).not.toContain("password");
    });
});
