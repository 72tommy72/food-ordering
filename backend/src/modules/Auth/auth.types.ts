import type { UserRole } from "./auth.model";
import type { PaginationMeta, PaginationParams } from "../../common/http/pagination";

/**
 * Auth's own input and response types.
 *
 * Deliberately NOT a second home for `IUser`, `UserRole`, `User` or `userSchema`:
 * those live in `auth.model.ts` and are imported from there by the authentication
 * middleware, the authorization middleware and the global Express request
 * declaration. Re-declaring any of them here would fork a contract that three
 * shared files already compile against, so `UserRole` is re-exported by
 * reference rather than restated.
 */
export type { UserRole };

/* -------------------------------------------------------------------------- */
/* Inputs - what the application accepts                                       */
/* -------------------------------------------------------------------------- */

/** `confirmPassword` is validated by Joi and never reaches the service: its only
 *  job is the equality check, so it is absent from this type on purpose. */
export interface RegisterInput {
    userName: string;
    email: string;
    password: string;
    /** The language emails and notifications are written in (default English). */
    language?: "en" | "ar";
    /** A friend's invitation code. */
    referralCode?: string;
}

export interface ActivateInput {
    activationCode: string;
}

export interface LoginInput {
    email: string;
    password: string;
}

export interface ForgetPasswordInput {
    email: string;
}

export interface ResetPasswordInput {
    email: string;
    forgetCode: string;
    password: string;
}

/** `PATCH /auth/me` - the only fields a person may change about themselves. */
export interface UpdateProfileInput {
    userName?: string;
    phone?: string;
    address?: string;
    /** The language notifications and pushes are written in. */
    language?: "en" | "ar";
    /** Order updates by SMS, when the platform sends them (default on). */
    smsNotifications?: boolean;
}

/** What the repository writes for a profile update: only the keys supplied. */
export type ProfileAttributes = UpdateProfileInput;

/** `POST /auth/change-password`. `confirmPassword` is checked by Joi only. */
export interface ChangePasswordInput {
    /** Required unless the account has no password yet (made by Google/Apple sign-in). */
    currentPassword?: string;
    password: string;
}

/**
 * The roles an administrator can hand out. `admin` is deliberately absent: no
 * request creates an administrator (the first one comes from `npm run
 * seed:admin`), and no request can demote one - see `authRepository.updateRole`.
 */
export const GRANTABLE_ROLES = ["customer", "vendor", "driver"] as const;
export type GrantableRole = (typeof GRANTABLE_ROLES)[number];

/** `GET /auth/users` - the administrators' account directory. */
export interface ListUsersQuery extends PaginationParams {
    role?: UserRole;
    isConfirmed?: boolean;
    /** Case-insensitive substring over email and username. */
    q?: string;
}

export interface UpdateRoleInput {
    id: string;
    role: GrantableRole;
}

/* -------------------------------------------------------------------------- */
/* Outputs - the API contract                                                  */
/* -------------------------------------------------------------------------- */

/**
 * The only shape of a user this API has ever published: an explicit whitelist,
 * built fresh rather than serialised from a document.
 *
 * `phone` and `address` are optional on the schema and are emitted as `undefined`
 * when unset, which `JSON.stringify` drops - so the wire form of a fresh account
 * carries six keys, not eight. That is existing behaviour and is preserved.
 *
 * `updatedAt` and `__v` are absent by omission, and have always been.
 */
export interface PublicUser {
    _id: string;
    userName: string;
    email: string;
    role: UserRole;
    isConfirmed: boolean;
    phone?: string;
    address?: string;
    /** "en" until the person chooses Arabic. */
    language: "en" | "ar";
    /** `phone` was proven with a texted code (POST /auth/phone/verify). */
    phoneVerified: boolean;
    /** False for an account made by Google/Apple sign-in that has not set a password yet. */
    hasPassword: boolean;
    /** Google / Apple profiles that can sign in to this account. */
    linkedAccounts: Array<"google" | "apple">;
    /** Order updates by SMS to the verified phone, when the platform sends them. */
    smsNotifications: boolean;
    createdAt: string;
}

/** Anything the mapper can project. `IUser` satisfies this structurally, which is
 *  how `GET /auth/me` maps the document the middleware already loaded without the
 *  service having to know what a Mongoose document is. */
export interface PublicUserSource {
    _id: unknown;
    userName: string;
    email: string;
    role: UserRole;
    isConfirmed: boolean;
    phone?: string;
    address?: string;
    language?: "en" | "ar";
    phoneVerifiedAt?: Date;
    verifiedPhone?: string;
    hasPassword?: boolean;
    socialAccounts?: Array<{ provider: "google" | "apple" }>;
    smsNotifications?: boolean;
    createdAt: Date;
}

export interface RegisterResult {
    message: string;
    user: PublicUser;
}

export interface LoginResult {
    message: string;
    token: string;
    user: PublicUser;
}

export interface UserResult {
    user: PublicUser;
}

export interface MessageResult {
    message: string;
}

export interface UserListResult {
    users: PublicUser[];
    pagination: PaginationMeta;
}

export interface UserUpdatedResult {
    message: string;
    user: PublicUser;
}
