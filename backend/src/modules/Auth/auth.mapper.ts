import { normalizePhone } from "../../common/phone";
import { PublicUser, PublicUserSource } from "./auth.types";

/**
 * The public shape of a user. This is the projection the service has always
 * applied - it was called `publicUser` and lived inline in `auth.service.ts`;
 * only its address changed.
 *
 * Two things about it are load-bearing and must not drift:
 *
 *  1. It is a FRESH plain object, not a serialised document. Nothing here goes
 *     through the model's `toJSON`, so the whitelist below is the only reason
 *     `password`, `activationCode`, `forgetCode` and `forgetCodeExpiresAt` are
 *     absent from every Auth response.
 *
 *  2. That does NOT make the model's transform redundant. `select: false` keeps
 *     those fields out of memory, this whitelist keeps them out of the response,
 *     and the transform on the schema is the third layer that still holds if a
 *     future endpoint ever returns a document directly. All three stay.
 *
 * `updatedAt` and `__v` are absent by omission and always have been. `phone` and
 * `address` are emitted as `undefined` when unset - `JSON.stringify` drops them,
 * which is exactly what the endpoints did before.
 */
export const toPublicUser = (user: PublicUserSource): PublicUser => ({
    _id: String(user._id),
    userName: user.userName,
    email: user.email,
    role: user.role,
    isConfirmed: user.isConfirmed,
    phone: user.phone,
    address: user.address,
    language: user.language ?? "en",
    phoneVerified: !!user.phoneVerifiedAt && !!user.verifiedPhone && normalizePhone(user.phone ?? "") === user.verifiedPhone,
    hasPassword: user.hasPassword !== false,
    linkedAccounts: [...new Set((user.socialAccounts ?? []).map((a) => a.provider))],
    smsNotifications: user.smsNotifications !== false,
    createdAt: user.createdAt.toISOString(),
});
