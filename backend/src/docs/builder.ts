/**
 * Small builders for the OpenAPI document.
 *
 * The original seven modules document themselves with long hand-written
 * objects. The modules added for the multi-restaurant platform use these
 * builders instead, so every operation states the same things the same way:
 * who may call it, what it takes, what it answers, and every error code a
 * client can branch on. `tests/unit/api-surface-docs.test.ts` fails if a
 * mounted route is missing from the document or a documented route is not
 * mounted.
 */

type Json = Record<string, unknown>;

export const errorSchema = {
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

/** A documented failure: the description names every code the status can carry. */
export const failure = (description: string, code: string, message: string) => ({
    description,
    content: { "application/json": { schema: errorSchema, example: { success: false, error: { message, code } } } },
});

export const validationFailed = failure(
    "VALIDATION_ERROR - the request failed its schema (details lists each field). Unknown keys are stripped.",
    "VALIDATION_ERROR",
    "Validation failed"
);

export const unauthenticated = failure(
    "TOKEN_MISSING / TOKEN_MALFORMED / INVALID_TOKEN / TOKEN_EXPIRED / SESSION_REVOKED / USER_NOT_FOUND - " +
        "the bearer token is absent, invalid, expired or no longer an active session",
    "SESSION_REVOKED",
    "Session expired, please log in again"
);

export const forbidden = failure(
    "FORBIDDEN - the caller's role may not use this route; ACCOUNT_NOT_ACTIVATED - the account is unconfirmed",
    "FORBIDDEN",
    "You are not allowed to access this resource"
);

export const PUBLIC = { security: [] as unknown[] };
export const BEARER = { security: [{ bearerAuth: [] }] };

export interface Param {
    name: string;
    description?: string;
    example?: string;
}

export interface QueryParam {
    name: string;
    schema: Json;
    description?: string;
    required?: boolean;
}

export interface OperationSpec {
    tag: string;
    summary: string;
    description?: string;
    /** Omit for public routes. */
    roles?: string[];
    params?: Param[];
    query?: QueryParam[];
    body?: { example: Json; schema?: Json; multipart?: boolean; required?: boolean };
    ok: { status?: number; description: string; example: Json };
    /** status -> response. 401/403 are added automatically for protected routes. */
    errors?: Record<number, unknown>;
}

const objectIdParam = (p: Param) => ({
    name: p.name,
    in: "path",
    required: true,
    description: p.description ?? "MongoDB ObjectId",
    schema: { type: "string", example: p.example ?? "665f1a119a3e4d0012ab3400" },
});

/** Infers a permissive JSON schema from an example, so the document stays honest. */
const schemaOf = (value: unknown): Json => {
    if (Array.isArray(value)) return { type: "array", items: value.length ? schemaOf(value[0]) : {} };
    if (value === null) return { nullable: true };
    switch (typeof value) {
        case "string":
            return { type: "string" };
        case "number":
            return { type: "number" };
        case "boolean":
            return { type: "boolean" };
        case "object": {
            const properties: Json = {};
            for (const [key, v] of Object.entries(value as Json)) properties[key] = schemaOf(v);
            return { type: "object", properties };
        }
        default:
            return {};
    }
};

export const op = (spec: OperationSpec): Json => {
    const isProtected = !!spec.roles?.length;
    const roleNote = isProtected ? `**Access:** ${spec.roles!.join(", ")}.` : "**Access:** public.";
    const status = spec.ok.status ?? 200;
    const okBody = { success: true, ...spec.ok.example };

    const responses: Record<number, unknown> = {
        [status]: {
            description: spec.ok.description,
            content: { "application/json": { schema: schemaOf(okBody), example: okBody } },
        },
        ...(spec.body || spec.query?.length || spec.params?.length ? { 422: validationFailed } : {}),
        ...(isProtected ? { 401: unauthenticated, 403: forbidden } : {}),
        ...(spec.errors ?? {}),
    };

    const parameters = [
        ...(spec.params ?? []).map(objectIdParam),
        ...(spec.query ?? []).map((q) => ({
            name: q.name,
            in: "query",
            required: q.required ?? false,
            description: q.description,
            schema: q.schema,
        })),
    ];

    return {
        tags: [spec.tag],
        summary: spec.summary,
        description: [spec.description, roleNote].filter(Boolean).join("\n\n"),
        ...(isProtected ? BEARER : PUBLIC),
        ...(parameters.length ? { parameters } : {}),
        ...(spec.body
            ? {
                  requestBody: {
                      required: spec.body.required ?? true,
                      content: {
                          [spec.body.multipart ? "multipart/form-data" : "application/json"]: {
                              schema: spec.body.schema ?? schemaOf(spec.body.example),
                              example: spec.body.example,
                          },
                      },
                  },
              }
            : {}),
        responses,
    };
};

/** Standard paging query parameters. */
export const pagingQuery = (maxLimit = 100): QueryParam[] => [
    { name: "page", schema: { type: "integer", minimum: 1, default: 1 } },
    { name: "limit", schema: { type: "integer", minimum: 1, maximum: maxLimit, default: 20 } },
];

export const paginationExample = {
    page: 1,
    limit: 20,
    total: 1,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
};
