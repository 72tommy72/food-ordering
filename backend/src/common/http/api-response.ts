import { Response } from "express";
import { PaginationMeta } from "./pagination";

/**
 * Formalises the success envelope the API already uses, so controllers stop
 * hand-assembling `{ success: true, ...data }` at every call site.
 *
 * The shape is unchanged on purpose: every existing endpoint answers
 * `{ success: true, <named key>: ... }`, and six other modules still build it by
 * hand. Introducing a different envelope for Product would have made the API
 * inconsistent with itself and broken existing clients, so this helper only
 * gives that convention a single typed implementation. Other modules can adopt
 * it later with no migration.
 *
 * The failure envelope is owned by the central error handler and is not
 * duplicated here.
 */

export type SuccessBody<T extends object> = { success: true } & T;

export const sendSuccess = <T extends object>(res: Response, status: number, payload: T): Response =>
    res.status(status).json({ success: true, ...payload } satisfies SuccessBody<T>);

/** A list response: the items under their own domain key, plus pagination meta. */
export const sendPaginated = <K extends string, T>(
    res: Response,
    key: K,
    items: T[],
    pagination: PaginationMeta,
    status = 200
): Response => res.status(status).json({ success: true, [key]: items, pagination });
