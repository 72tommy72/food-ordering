import crypto from "crypto";

/**
 * One-way digests for secrets the server has to recognise but never needs to
 * read back: session tokens and password-reset codes.
 *
 * SHA-256 rather than bcrypt, deliberately. Both inputs are either long and
 * random (a signed JWT) or short-lived and attempt-limited (a 6-digit code valid
 * for ten minutes and dead after five wrong guesses), so what matters is that a
 * copy of the database does not hand out working secrets - not that the digest
 * is slow. A fast digest also keeps the session lookup that runs on every
 * authenticated request a plain indexed equality match.
 */
export const sha256Hex = (value: string): string =>
    crypto.createHash("sha256").update(value, "utf8").digest("hex");

/**
 * Constant-time comparison of two hex digests. Unequal lengths are simply not
 * equal - `timingSafeEqual` would throw on them, and the length of a SHA-256 hex
 * digest is public anyway.
 */
export const digestsMatch = (a: string, b: string): boolean => {
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
};
