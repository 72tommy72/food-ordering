/**
 * Rewritten against the router, the Joi schemas, the controller and the service.
 *
 * All seven paths were already correct - unlike Order's, none of them was a
 * phantom - but almost everything inside them was wrong: `/auth/register`
 * documented a `name` field the schema does not accept and omitted the required
 * `confirmPassword`; `/auth/reset-password` documented `{ token, newPassword }`
 * when the endpoint takes `{ email, forgetCode, password, confirmPassword }`;
 * `/auth/forget-password` documented a `400 "Email not found"` that contradicts
 * the endpoint's deliberate anti-enumeration behaviour; every validation failure
 * was documented as 400 when it answers 422; activation failure was documented as
 * 400 when it answers 404; the password policy was `minLength 6` against a real
 * min-8-with-lower-upper-digit rule; 502, 429, 403 and 409 were missing entirely;
 * no response envelope was described anywhere; and the five public routes did not
 * override the spec-level bearer requirement, so Swagger UI presented them as
 * needing a token.
 */

/** The only user shape this API publishes. Built by the mapper, never serialised
 *  from a document, so nothing else can appear here. */
const publicUserSchema = {
    type: "object",
    properties: {
        _id: { type: "string", example: "665f1a119a3e4d0012ab3400" },
        userName: { type: "string", example: "tester" },
        email: { type: "string", format: "email", example: "tester@example.com" },
        role: { type: "string", enum: ["customer", "vendor", "driver", "admin"], example: "customer" },
        isConfirmed: { type: "boolean", example: false },
        phone: { type: "string", description: "Absent from the response when unset", example: "01000000000" },
        address: { type: "string", description: "Absent from the response when unset", example: "12 Test Street, Cairo" },
        language: { type: "string", enum: ["en", "ar"], description: "The language notifications and pushes are written in", example: "en" },
        phoneVerified: { type: "boolean", description: "`phone` was proven with a texted code", example: false },
        hasPassword: { type: "boolean", description: "False for an account made by Google/Apple sign-in that has not set a password yet", example: true },
        linkedAccounts: { type: "array", items: { type: "string", enum: ["google", "apple"] }, description: "Google / Apple profiles that sign in to this account", example: [] },
        smsNotifications: { type: "boolean", description: "Order updates by SMS to the verified phone, when the platform sends them", example: true },
        createdAt: { type: "string", format: "date-time", example: "2026-03-01T10:00:00.000Z" },
    },
    required: ["_id", "userName", "email", "role", "isConfirmed", "language", "phoneVerified", "hasPassword", "linkedAccounts", "smsNotifications", "createdAt"],
};

/** A fresh account has no phone or address, so those two keys are simply absent. */
const publicUserExample = {
    _id: "665f1a119a3e4d0012ab3400",
    userName: "tester",
    email: "tester@example.com",
    role: "customer",
    isConfirmed: false,
    language: "en",
    phoneVerified: false,
    hasPassword: true,
    linkedAccounts: [],
    smsNotifications: true,
    createdAt: "2026-03-01T10:00:00.000Z",
};

/** Every failure in this API renders through one central handler. */
const errorSchema = {
    type: "object",
    properties: {
        success: { type: "boolean", enum: [false] },
        error: {
            type: "object",
            properties: {
                message: { type: "string" },
                code: { type: "string" },
                details: {
                    type: "array",
                    description: "Present on 422 only: one entry per rejected field",
                    items: {
                        type: "object",
                        properties: { field: { type: "string" }, message: { type: "string" } },
                    },
                },
            },
            required: ["message", "code"],
        },
    },
    required: ["success", "error"],
};

const errorResponse = (description: string, example: { message: string; code: string }) => ({
    description,
    content: { "application/json": { schema: errorSchema, example: { success: false, error: example } } },
});

const validationError = errorResponse(
    "VALIDATION_ERROR - the request failed its schema. Unknown keys are stripped rather than rejected.",
    { message: "Validation failed", code: "VALIDATION_ERROR" }
);

const rateLimited = (window: string, limit: number) =>
    errorResponse(`RATE_LIMITED - more than ${limit} requests in ${window} from this address.`, {
        message: "Too many requests, please try again later",
        code: "RATE_LIMITED",
    });

const emailSendFailed = errorResponse(
    "EMAIL_SEND_FAILED - the mail server rejected or could not be reached. The write that " +
        "precedes the send is NOT rolled back: the account (or the reset code) is already stored " +
        "and the request can simply be repeated.",
    { message: "Could not send the activation email, please try again later", code: "EMAIL_SEND_FAILED" }
);

/** The six ways the authentication middleware can refuse a bearer token. */
const unauthenticated = {
    description:
        "TOKEN_MISSING - no Authorization header; " +
        "TOKEN_MALFORMED - wrong prefix or empty token; " +
        "INVALID_TOKEN - the JWT does not verify; " +
        "TOKEN_EXPIRED - the JWT is past its expiry; " +
        "SESSION_REVOKED - the token is not an active session (logged out, or invalidated by a password reset); " +
        "USER_NOT_FOUND - the account behind the token no longer exists",
    content: {
        "application/json": {
            schema: errorSchema,
            example: { success: false, error: { message: "Session expired, please log in again", code: "SESSION_REVOKED" } },
        },
    },
};

const notActivated = errorResponse(
    "ACCOUNT_NOT_ACTIVATED - the account exists but has never been confirmed",
    { message: "Please activate your account first", code: "ACCOUNT_NOT_ACTIVATED" }
);

/** Public routes must clear the spec-level bearer requirement explicitly. */
const PUBLIC = { security: [] as unknown[] };

const authDocs = {
    "/auth/register": {
        post: {
            tags: ["Auth"],
            summary: "Register a new account",
            description:
                "Creates the account, stores a 64-character activation code and emails the confirmation " +
                "link. The code is never part of the response. Registering again over an account that " +
                "has not been confirmed re-sends the SAME activation link and changes nothing else - the " +
                "pending account keeps its username and password - which is what makes a failed activation " +
                "email recoverable without letting anyone overwrite a pending account. Rate limited to 5 " +
                "requests per hour per address.",
            ...PUBLIC,
            requestBody: {
                required: true,
                content: {
                    "application/json": {
                        schema: {
                            type: "object",
                            required: ["userName", "email", "password", "confirmPassword"],
                            properties: {
                                userName: {
                                    type: "string",
                                    minLength: 3,
                                    maxLength: 20,
                                    description: "Alphanumeric only",
                                    example: "tester",
                                },
                                email: { type: "string", format: "email", example: "tester@example.com" },
                                password: {
                                    type: "string",
                                    minLength: 8,
                                    maxLength: 64,
                                    description:
                                        "At least 8 characters, with at least one lowercase letter, one uppercase letter and one digit",
                                    example: "Passw0rdTest",
                                },
                                confirmPassword: {
                                    type: "string",
                                    description: "Must equal password",
                                    example: "Passw0rdTest",
                                },
                                language: {
                                    type: "string",
                                    enum: ["en", "ar"],
                                    description: "Optional. The language the activation email and later notifications are written in (default en)",
                                    example: "ar",
                                },
                                referralCode: {
                                    type: "string",
                                    description:
                                        "Optional. A friend's invitation code (GET /wallet shows each customer theirs). When the platform's " +
                                        "referral rewards are on, both people are credited once this account's first order is delivered. " +
                                        "An unknown code is refused with 422 INVALID_REFERRAL_CODE.",
                                    example: "K7QX2MA",
                                },
                            },
                        },
                        example: {
                            userName: "tester",
                            email: "tester@example.com",
                            password: "Passw0rdTest",
                            confirmPassword: "Passw0rdTest",
                        },
                    },
                },
            },
            responses: {
                201: {
                    description: "Account created and the activation email accepted by the mail server",
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                properties: {
                                    success: { type: "boolean", enum: [true] },
                                    message: { type: "string" },
                                    user: publicUserSchema,
                                },
                                required: ["success", "message", "user"],
                            },
                            example: {
                                success: true,
                                message: "Account created. Check your email to activate it.",
                                user: publicUserExample,
                            },
                        },
                    },
                },
                409: errorResponse("EMAIL_TAKEN - a CONFIRMED account already uses this address", {
                    message: "An account with this email already exists",
                    code: "EMAIL_TAKEN",
                }),
                422: validationError,
                429: rateLimited("1 hour", 5),
                502: emailSendFailed,
            },
        },
    },

    "/auth/confirm-email/{activationCode}": {
        get: {
            tags: ["Auth"],
            summary: "Activate an account with the emailed code",
            description:
                "The link the registration email contains. A code is single-use: the same operation that " +
                "confirms the account removes the code, so a second attempt answers 404. A browser (a request that " +
                "prefers HTML) is sent on with `303` to the web app: `CLIENT_URL/account/activated?status=success`, or " +
                "`?status=invalid&code=INVALID_ACTIVATION_CODE`. Apps and API clients get the JSON below.",
            ...PUBLIC,
            parameters: [
                {
                    name: "activationCode",
                    in: "path",
                    required: true,
                    schema: {
                        type: "string",
                        minLength: 64,
                        maxLength: 64,
                        pattern: "^[0-9a-fA-F]{64}$",
                        example: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
                    },
                    description: "Exactly 64 hexadecimal characters, or the request answers 422",
                },
            ],
            responses: {
                200: {
                    description: "Account activated",
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                properties: {
                                    success: { type: "boolean", enum: [true] },
                                    message: { type: "string" },
                                },
                                required: ["success", "message"],
                            },
                            example: {
                                success: true,
                                message: "Account activated successfully. You can log in now.",
                            },
                        },
                    },
                },
                404: errorResponse(
                    "INVALID_ACTIVATION_CODE - no account carries this code, or it has already been used",
                    { message: "Invalid or already used activation code", code: "INVALID_ACTIVATION_CODE" }
                ),
                422: validationError,
            },
        },
    },

    "/auth/login": {
        post: {
            tags: ["Auth"],
            summary: "Sign in and receive a bearer token",
            description:
                "An unknown address and a wrong password are answered identically, so this endpoint " +
                "cannot be used to discover which addresses are registered. The token returned here is " +
                "also recorded server-side, which is what lets logout and a password reset revoke it " +
                "before it expires. Rate limited to 10 FAILED attempts per 15 minutes - a successful " +
                "login never counts against the budget.",
            ...PUBLIC,
            requestBody: {
                required: true,
                content: {
                    "application/json": {
                        schema: {
                            type: "object",
                            required: ["email", "password"],
                            properties: {
                                email: { type: "string", format: "email", example: "tester@example.com" },
                                password: {
                                    type: "string",
                                    minLength: 1,
                                    maxLength: 200,
                                    description:
                                        "Deliberately not held to the registration policy: accounts created " +
                                        "before the policy changed must still be able to sign in",
                                    example: "Passw0rdTest",
                                },
                            },
                        },
                        example: { email: "tester@example.com", password: "Passw0rdTest" },
                    },
                },
            },
            responses: {
                200: {
                    description: "Signed in",
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                properties: {
                                    success: { type: "boolean", enum: [true] },
                                    message: { type: "string" },
                                    token: { type: "string", description: "Send as `Authorization: Bearer <token>`" },
                                    user: publicUserSchema,
                                },
                                required: ["success", "message", "token", "user"],
                            },
                            example: {
                                success: true,
                                message: "Login successful",
                                token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
                                user: { ...publicUserExample, isConfirmed: true },
                            },
                        },
                    },
                },
                401: errorResponse("INVALID_CREDENTIALS - unknown address or wrong password, indistinguishably", {
                    message: "Incorrect email or password",
                    code: "INVALID_CREDENTIALS",
                }),
                403: notActivated,
                422: validationError,
                429: rateLimited("15 minutes", 10),
            },
        },
    },

    "/auth/forget-password": {
        patch: {
            tags: ["Auth"],
            summary: "Request a password reset code",
            description:
                "Answers the same 200 and the same message whether or not the address is registered - " +
                "that is deliberate, and it is why there is no 404 here. When the address does exist, a " +
                "six-digit code valid for 10 minutes is stored and emailed. Rate limited to 5 requests " +
                "per hour per address.",
            ...PUBLIC,
            requestBody: {
                required: true,
                content: {
                    "application/json": {
                        schema: {
                            type: "object",
                            required: ["email"],
                            properties: { email: { type: "string", format: "email", example: "tester@example.com" } },
                        },
                        example: { email: "tester@example.com" },
                    },
                },
            },
            responses: {
                200: {
                    description:
                        "Acknowledged. Identical for a registered and an unregistered address.",
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                properties: {
                                    success: { type: "boolean", enum: [true] },
                                    message: { type: "string" },
                                },
                                required: ["success", "message"],
                            },
                            example: {
                                success: true,
                                message: "If that email is registered, a reset code has been sent.",
                            },
                        },
                    },
                },
                422: validationError,
                429: rateLimited("1 hour", 5),
                502: errorResponse(
                    "EMAIL_SEND_FAILED - the reset code was stored and remains valid for its ten minutes; " +
                        "only the delivery failed, so the request can be repeated.",
                    { message: "Could not send the reset email, please try again later", code: "EMAIL_SEND_FAILED" }
                ),
            },
        },
    },

    "/auth/reset-password": {
        patch: {
            tags: ["Auth"],
            summary: "Set a new password with an emailed reset code",
            description:
                "The code is consumed on use and every existing session for the account is revoked, so " +
                "any device that was signed in must sign in again. Rate limited with the login budget: " +
                "10 failed attempts per 15 minutes.",
            ...PUBLIC,
            requestBody: {
                required: true,
                content: {
                    "application/json": {
                        schema: {
                            type: "object",
                            required: ["email", "forgetCode", "password", "confirmPassword"],
                            properties: {
                                email: { type: "string", format: "email", example: "tester@example.com" },
                                forgetCode: {
                                    type: "string",
                                    minLength: 6,
                                    maxLength: 6,
                                    pattern: "^\\d{6}$",
                                    description: "The six-digit code from the reset email",
                                    example: "042917",
                                },
                                password: {
                                    type: "string",
                                    minLength: 8,
                                    maxLength: 64,
                                    description:
                                        "At least 8 characters, with at least one lowercase letter, one uppercase letter and one digit",
                                    example: "Str0ngerPass",
                                },
                                confirmPassword: {
                                    type: "string",
                                    description: "Must equal password",
                                    example: "Str0ngerPass",
                                },
                            },
                        },
                        example: {
                            email: "tester@example.com",
                            forgetCode: "042917",
                            password: "Str0ngerPass",
                            confirmPassword: "Str0ngerPass",
                        },
                    },
                },
            },
            responses: {
                200: {
                    description: "Password changed and every session revoked",
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                properties: {
                                    success: { type: "boolean", enum: [true] },
                                    message: { type: "string" },
                                },
                                required: ["success", "message"],
                            },
                            example: {
                                success: true,
                                message: "Password changed successfully. Please log in again.",
                            },
                        },
                    },
                },
                400: {
                    description:
                        "INVALID_RESET_CODE - no code is outstanding for this address, or it does not match; " +
                        "RESET_CODE_EXPIRED - the code is older than ten minutes",
                    content: {
                        "application/json": {
                            schema: errorSchema,
                            example: { success: false, error: { message: "Invalid reset code", code: "INVALID_RESET_CODE" } },
                        },
                    },
                },
                422: validationError,
                429: rateLimited("15 minutes", 10),
            },
        },
    },

    "/auth/me": {
        get: {
            tags: ["Auth"],
            summary: "The signed-in account",
            description: "Returns the same public projection every other Auth response uses.",
            security: [{ bearerAuth: [] }],
            responses: {
                200: {
                    description: "The caller's account",
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                properties: {
                                    success: { type: "boolean", enum: [true] },
                                    user: publicUserSchema,
                                },
                                required: ["success", "user"],
                            },
                            example: { success: true, user: { ...publicUserExample, isConfirmed: true } },
                        },
                    },
                },
                401: unauthenticated,
                403: notActivated,
            },
        },
    },

    "/auth": {
        get: {
            tags: ["Auth"],
            summary: "Sign out",
            description:
                "Revokes the session this request authenticated with, and only that one - other devices " +
                "stay signed in. The token is rejected with SESSION_REVOKED from the next request onward.",
            security: [{ bearerAuth: [] }],
            responses: {
                200: {
                    description: "Signed out",
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                properties: {
                                    success: { type: "boolean", enum: [true] },
                                    message: { type: "string" },
                                },
                                required: ["success", "message"],
                            },
                            example: { success: true, message: "Logged out successfully" },
                        },
                    },
                },
                401: unauthenticated,
                403: notActivated,
            },
        },
    },
};

export default authDocs;
