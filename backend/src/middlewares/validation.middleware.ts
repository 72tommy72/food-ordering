import { NextFunction, Request, RequestHandler, Response } from "express";
import Joi from "joi";
import { Types } from "mongoose";
import { AppError } from "../common/errors/app-error";

/** Joi `.custom()` helper: rejects anything that is not a valid ObjectId. */
export const isValidIdObject = (value: unknown, helper: Joi.CustomHelpers): unknown => {
    return Types.ObjectId.isValid(value as string) ? value : helper.message({ custom: "Invalid objectId" });
};

/**
 * Validates body + params + query against a single schema (the shape every
 * existing route already relies on).
 *
 *  - a failure becomes a 422 AppError, which the central handler renders;
 *  - the validated (coerced, unknown-stripped) values are written back onto
 *    req.body, so handlers see numbers as numbers and cannot be fed extra
 *    fields the schema does not declare;
 *  - the whole validated object is also exposed on `req.validated`. Query string
 *    values arrive as strings and are only coerced during validation, so a
 *    handler that needs `?page=2` as a number has to read it from here rather
 *    than from `req.query`. Purely additive - existing handlers are unaffected.
 */
export const isValid = <T>(schema: Joi.ObjectSchema<T>): RequestHandler => {
    return (req: Request, _res: Response, next: NextFunction) => {
        // Precedence: the path wins, then the body, then the query string. The
        // query used to win, which let `?id=` override `/:id` - and let a valid
        // query copy satisfy the schema while the handler read an unvalidated
        // path value (a public 500). The path is the resource being addressed; it
        // is never overridable.
        const input = { ...req.query, ...req.body, ...req.params };

        const { value, error } = schema.validate(input, {
            abortEarly: false,
            stripUnknown: true,
            convert: true,
        });

        if (error) {
            return next(
                new AppError(
                    "Validation failed",
                    422,
                    "VALIDATION_ERROR",
                    error.details.map((d) => ({ field: d.path.join("."), message: d.message }))
                )
            );
        }

        req.validated = value as Record<string, unknown>;

        // Reflect coerced values back, and drop body keys the schema does not know about.
        const source = value as Record<string, unknown>;
        const nextBody: Record<string, unknown> = {};
        for (const key of Object.keys(req.body ?? {})) {
            if (Object.prototype.hasOwnProperty.call(source, key)) nextBody[key] = source[key];
        }
        req.body = nextBody;

        return next();
    };
};

/**
 * Reads the object `isValid` produced, typed as the schema that produced it.
 *
 * The cast is the single boundary between Joi's runtime guarantee and the
 * compiler: it is only sound when the handler is mounted behind
 * `isValid(schemaFor<T>)`, which is why it lives here with a name that says so
 * rather than being written inline as `as any` in each controller.
 */
export const validatedInput = <T>(req: Request): T => req.validated as T;

export default isValid;
