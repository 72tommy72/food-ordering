import bcrypt from "bcryptjs";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { authRepository } from "./auth.repository";
import { normalizePhone } from "../../common/phone";
import { toPublicUser } from "./auth.mapper";
import {
    ActivateInput,
    ChangePasswordInput,
    ForgetPasswordInput,
    ListUsersQuery,
    LoginInput,
    LoginResult,
    MessageResult,
    ProfileAttributes,
    PublicUserSource,
    RegisterInput,
    RegisterResult,
    ResetPasswordInput,
    UpdateProfileInput,
    UpdateRoleInput,
    UserListResult,
    UserResult,
    UserUpdatedResult,
} from "./auth.types";
import { sendEmail } from "../../utils/sendEmail";
import { activationEmail, resetCodeEmail } from "../../utils/emailTemplates";
import logger from "../../utils/logger";
import { AppError } from "../../common/errors/app-error";
import { digestsMatch, sha256Hex } from "../../common/security/hash";
import { env } from "../../config/env";
import { disconnectUser } from "../Realtime/realtime.hub";
import { deviceRepository } from "../Notification/device.repository";
import { Actor } from "../../common/types/actor";
import { recordAudit } from "../Audit/audit.service";
import { withdrawDriver } from "../Driver/driver.service";
import { teamRepository } from "../Team/team.repository";

/**
 * Auth business layer.
 *
 * Knows nothing about Express and nothing about Mongoose: the queries are the
 * repository's, the response shape is the mapper's, and what is left here is the
 * part that is actually Auth - hashing, code generation, signing, sending mail,
 * and above all the ORDER those happen in.
 *
 *  1. Register and forget-password PERSIST BEFORE THEY SEND. A failed email
 *     leaves a live activation or reset code and answers 502; retrying resends.
 *  2. Login does the same work - including a bcrypt comparison - for an unknown
 *     email as for a wrong password, so neither the message nor the timing
 *     reveals which addresses are registered.
 *  3. Forget-password answers identically whether or not the address exists.
 *  4. A reset code is stored as a digest, and dies after MAX_RESET_ATTEMPTS
 *     wrong guesses: six digits are only safe when guessing is bounded per
 *     account, not just per IP.
 */

const FORGET_CODE_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const MAX_RESET_ATTEMPTS = 5;

/** Path must match the route registered in auth.router.ts (BUG-04). */
const activationLink = (code: string) => `${env.APP_URL}/auth/confirm-email/${code}`;

const newActivationCode = () => crypto.randomBytes(32).toString("hex");
const newForgetCode = () => crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");

/**
 * A real bcrypt hash of a throwaway value, computed once on first use and at
 * the configured cost, so an unknown-email login spends the same time in
 * bcrypt as a wrong password does (measured before this: 2 ms vs 80 ms).
 */
let dummyHash: Promise<string> | undefined;
const timingParityHash = () => (dummyHash ??= bcrypt.hash("timing-parity-placeholder", env.SALT_ROUNDS));

export async function register({ userName, email, password, language, referralCode }: RegisterInput): Promise<RegisterResult> {
    const existing = await authRepository.findByEmail(email);

    if (existing?.isConfirmed) {
        throw AppError.conflict("An account with this email already exists", "EMAIL_TAKEN");
    }

    // An invitation code must belong to a live account - and not to this one.
    let referredBy: string | undefined;
    if (referralCode) {
        const inviter = await authRepository.findByReferralCode(referralCode);
        if (!inviter || inviter.email === email.toLowerCase()) {
            throw new AppError("Validation failed", 422, "INVALID_REFERRAL_CODE", [{ field: "referralCode", message: "This invitation code is not valid" }]);
        }
        referredBy = String(inviter._id);
    }

    const hashedPassword = await bcrypt.hash(password, env.SALT_ROUNDS);
    const { user, activationCode, created } = await authRepository.createOrResendUnconfirmed({
        userName,
        email,
        password: hashedPassword,
        activationCode: newActivationCode(),
        ...(language ? { language } : {}),
        ...(referredBy ? { referredBy } : {}),
    });

    const mail = activationEmail(activationLink(activationCode), language ?? user.language ?? "en");
    const sent = await sendEmail({ to: email, subject: mail.subject, html: mail.html });

    if (!sent) {
        logger.error(`Failed to send activation email for user ${user._id}`);
        throw new AppError(
            "Could not send the activation email, please try again later",
            502,
            "EMAIL_SEND_FAILED"
        );
    }

    logger.info(`${created ? "Registered" : "Re-sent activation for"} user ${user._id}`);
    // The activation code is deliberately NOT part of the response.
    return { message: "Account created. Check your email to activate it.", user: toPublicUser(user) };
}

export async function activateAccount({ activationCode }: ActivateInput): Promise<MessageResult> {
    const user = await authRepository.activateByCode(activationCode);

    if (!user) {
        throw AppError.notFound("Invalid or already used activation code", "INVALID_ACTIVATION_CODE");
    }

    logger.info(`Activated account ${user._id}`);
    return { message: "Account activated successfully. You can log in now." };
}

export async function login({ email, password }: LoginInput, agent?: string): Promise<LoginResult> {
    const user = await authRepository.findByEmailWithPassword(email);

    // Same message AND the same bcrypt work for "no such user" and "wrong
    // password", so the endpoint cannot be used to enumerate accounts.
    const matches = await bcrypt.compare(password, user?.password ?? (await timingParityHash()));
    if (!user || !matches) {
        logger.info("Failed login attempt");
        throw AppError.unauthorized("Incorrect email or password", "INVALID_CREDENTIALS");
    }

    if (!user.isConfirmed) {
        throw AppError.forbidden("Please activate your account first", "ACCOUNT_NOT_ACTIVATED");
    }

    const token = await issueSession(user, agent);
    logger.info(`Login successful for user ${user._id}`);
    return { message: "Login successful", token, user: toPublicUser(user) };
}

/**
 * A new session for an account that has proved who it is (a password, or a
 * Google/Apple sign-in). `jwtid` makes every sign-in its own session: two
 * logins in the same second would otherwise produce the same token, and
 * signing one device out would sign the other out too.
 */
export async function issueSession(user: { _id: unknown; role: string }, agent?: string): Promise<string> {
    const token = jwt.sign(
        { userId: user._id, role: user.role },
        env.JWT_SECRET,
        { expiresIn: env.JWT_EXPIRES_IN, algorithm: "HS256", jwtid: crypto.randomUUID() } as jwt.SignOptions
    );

    // The middleware validates the JWT against the token collection, so a
    // sign-in has to record it - as a digest. The row expires exactly when the token does.
    const decoded = jwt.decode(token) as { exp: number };
    await authRepository.recordSession(sha256Hex(token), user._id as never, agent, new Date(decoded.exp * 1000));
    return token;
}

export async function forgetPassword({ email }: ForgetPasswordInput): Promise<MessageResult> {
    const user = await authRepository.findByEmail(email);

    // Always answer the same way so this endpoint cannot be used to enumerate accounts.
    const genericResponse = { message: "If that email is registered, a reset code has been sent." };

    if (!user) {
        logger.info("Password reset requested for an unknown email");
        return genericResponse;
    }

    const code = newForgetCode();
    await authRepository.savePasswordReset(user._id, sha256Hex(code), new Date(Date.now() + FORGET_CODE_TTL_MS));

    const mail = resetCodeEmail(code, user.language ?? "en");
    const sent = await sendEmail({ to: email, subject: mail.subject, html: mail.html });
    if (!sent) {
        logger.error(`Failed to send reset code to user ${user._id}`);
        throw new AppError("Could not send the reset email, please try again later", 502, "EMAIL_SEND_FAILED");
    }

    logger.info(`Password reset code sent to user ${user._id}`);
    return genericResponse;
}

export async function resetPassword({
    email,
    forgetCode,
    password,
}: ResetPasswordInput): Promise<MessageResult> {
    const user = await authRepository.findByEmailWithResetCode(email);

    if (!user || !user.forgetCode) {
        throw AppError.badRequest("Invalid reset code", "INVALID_RESET_CODE");
    }
    if (!user.forgetCodeExpiresAt || user.forgetCodeExpiresAt.getTime() < Date.now()) {
        throw AppError.badRequest("Reset code has expired, request a new one", "RESET_CODE_EXPIRED");
    }

    const digest = sha256Hex(forgetCode);
    if (!digestsMatch(digest, user.forgetCode)) {
        const left = await authRepository.recordFailedResetAttempt(user._id, MAX_RESET_ATTEMPTS);
        throw AppError.badRequest(
            left > 0 ? "Invalid reset code" : "Too many wrong codes. Request a new reset code.",
            "INVALID_RESET_CODE"
        );
    }

    // The digest, the expiry and the attempt count are re-checked inside the
    // write itself, so a code exhausted a moment ago cannot slip through here.
    const spent = await authRepository.consumeResetCode(
        user._id,
        digest,
        MAX_RESET_ATTEMPTS,
        await bcrypt.hash(password, env.SALT_ROUNDS)
    );
    if (!spent) throw AppError.badRequest("Invalid reset code", "INVALID_RESET_CODE");

    // Every existing session is invalidated after a password reset - and with
    // them the live connections and the devices that were receiving pushes.
    await authRepository.invalidateAllSessions(user._id);
    await deviceRepository.removeAllForUser(user._id);
    await disconnectUser(user._id);

    logger.info(`Password reset for user ${user._id}`);
    return { message: "Password changed successfully. Please log in again." };
}

/**
 * The authenticated document is already loaded by the middleware; it is
 * mapped, not serialised.
 */
export async function getUser(user: PublicUserSource): Promise<UserResult> {
    return { user: toPublicUser(user) };
}

export async function logout(userId: string, token?: string): Promise<MessageResult> {
    if (token) {
        // Log out this device only.
        await authRepository.invalidateSession(sha256Hex(token));
        await deviceRepository.removeForSession(userId, sha256Hex(token));
        await disconnectUser(userId, { tokenDigest: sha256Hex(token) });
    } else {
        await authRepository.invalidateAllSessions(userId);
        await deviceRepository.removeAllForUser(userId);
        await disconnectUser(userId);
    }
    logger.info(`Logout for user ${userId}`);
    return { message: "Logged out successfully" };
}

export interface SessionView {
    _id: string;
    device: string;
    current: boolean;
    createdAt: string;
}

/** A readable device name from a browser/app user-agent string. */
function deviceName(agent?: string): string {
    if (!agent) return "Unknown device";
    const os = /iPhone/.test(agent) ? "iPhone" : /iPad/.test(agent) ? "iPad" : /Android/.test(agent) ? "Android" : /Mac OS X|Macintosh/.test(agent) ? "macOS" : /Windows/.test(agent) ? "Windows" : /Linux/.test(agent) ? "Linux" : "";
    const app = /Edg\//.test(agent) ? "Edge" : /OPR\//.test(agent) ? "Opera" : /Chrome\//.test(agent) ? "Chrome" : /Firefox\//.test(agent) ? "Firefox" : /Safari\//.test(agent) ? "Safari" : "";
    return [app, os].filter(Boolean).join(" on ") || agent.slice(0, 40);
}

export async function listSessions(userId: string, currentToken?: string): Promise<{ sessions: SessionView[] }> {
    const rows = await authRepository.listSessions(userId);
    const current = currentToken ? sha256Hex(currentToken) : "";
    return { sessions: rows.map((r) => ({ _id: String(r._id), device: deviceName(r.agent), current: r.token === current, createdAt: r.createdAt.toISOString() })) };
}

export async function revokeSession(userId: string, sessionId: string, currentToken?: string): Promise<MessageResult> {
    const mine = await authRepository.listSessions(userId);
    const row = mine.find((r) => String(r._id) === sessionId);
    if (!row) throw AppError.notFound("Session not found", "SESSION_NOT_FOUND");
    if (currentToken && row.token === sha256Hex(currentToken)) throw AppError.conflict("Use sign out for this device", "CURRENT_SESSION");
    await authRepository.invalidateSessionById(userId, sessionId);
    await deviceRepository.removeForSession(userId, row.token);
    await disconnectUser(userId, { tokenDigest: row.token });
    return { message: "Device signed out" };
}

export async function logoutEverywhere(userId: string): Promise<MessageResult> {
    await authRepository.invalidateAllSessions(userId);
    await deviceRepository.removeAllForUser(userId);
    await disconnectUser(userId);
    logger.info(`Logout on every device for user ${userId}`);
    return { message: "Logged out on every device" };
}

/* -------------------------------------------------------------------------- */
/* Self-service                                                                */
/* -------------------------------------------------------------------------- */

/**
 * `PATCH /auth/me`. Email and role are not editable here, by design: an email
 * change needs its own verification loop, and roles are an administrator's.
 */
export async function updateProfile(userId: string, input: UpdateProfileInput): Promise<UserUpdatedResult> {
    const attributes: ProfileAttributes = {};
    if (input.userName !== undefined) attributes.userName = input.userName;
    if (input.phone !== undefined) attributes.phone = input.phone;
    if (input.address !== undefined) attributes.address = input.address;
    if (input.language !== undefined) attributes.language = input.language;
    if (input.smsNotifications !== undefined) attributes.smsNotifications = input.smsNotifications;

    // A new number is not a verified one: the proof goes with the old number.
    const current = input.phone !== undefined ? await authRepository.findById(userId) : null;
    const phoneChanged = !!current?.verifiedPhone && normalizePhone(input.phone ?? "") !== current.verifiedPhone;
    const user = await authRepository.updateProfile(userId, attributes, phoneChanged);
    if (!user) throw AppError.unauthorized("User no longer exists", "USER_NOT_FOUND");
    return { message: "Profile updated", user: toPublicUser(user) };
}

/**
 * `POST /auth/change-password` for a signed-in person. The current password is
 * required even though the session is valid - a borrowed unlocked phone must
 * not be enough to lock the owner out. Every OTHER session is revoked; the one
 * making the request stays signed in.
 */
export async function changePassword(
    userId: string,
    currentToken: string | undefined,
    { currentPassword, password }: ChangePasswordInput
): Promise<MessageResult> {
    const user = await authRepository.findByIdWithPassword(userId);
    if (!user) throw AppError.unauthorized("User no longer exists", "USER_NOT_FOUND");

    // An account made by Google/Apple sign-in sets its first password without one.
    if (user.hasPassword !== false && !(currentPassword && (await bcrypt.compare(currentPassword, user.password)))) {
        throw AppError.badRequest("Current password is incorrect", "INVALID_CURRENT_PASSWORD");
    }

    await authRepository.applyNewPassword(userId, await bcrypt.hash(password, env.SALT_ROUNDS));
    if (currentToken) {
        await authRepository.invalidateOtherSessions(userId, sha256Hex(currentToken));
        await deviceRepository.removeAllButSession(userId, sha256Hex(currentToken));
        await disconnectUser(userId, { keepDigest: sha256Hex(currentToken) });
    } else {
        await authRepository.invalidateAllSessions(userId);
        await deviceRepository.removeAllForUser(userId);
        await disconnectUser(userId);
    }

    logger.info(`Password changed for user ${userId}`);
    return { message: "Password changed. Other devices have been signed out." };
}

/* -------------------------------------------------------------------------- */
/* Administration                                                              */
/* -------------------------------------------------------------------------- */

export async function listUsers(query: ListUsersQuery): Promise<UserListResult> {
    const page = await authRepository.findPage(query);
    return { users: page.items.map(toPublicUser), pagination: page.meta };
}

/**
 * Moves an account between customer, vendor and driver.
 *
 * The repository's filter makes administrators unmatchable, so an attempt on
 * one answers 404 exactly like an unknown id. An account leaving the driver
 * role is switched off on the rota in the same request, so dispatch can no
 * longer hand it an order.
 */
export async function updateUserRole(actor: Actor, { id, role }: UpdateRoleInput): Promise<UserUpdatedResult> {
    const changed = await authRepository.updateRole(id, role);
    if (!changed) throw AppError.notFound("User not found", "USER_NOT_FOUND");

    if (changed.before.role === "driver" && role !== "driver") {
        await withdrawDriver(changed.before._id);
    }
    // Leaving the vendor role ends every staff membership - it must not come back with the role.
    if (changed.before.role === "vendor" && role !== "vendor") await teamRepository.removeAllForUser(id);

    // Live connections carry the role they were opened with: make them reconnect.
    await disconnectUser(id);
    await recordAudit(actor, "user.role.update", "user", id, ["role"]);
    logger.info(`Role of user ${id} changed from ${changed.before.role} to ${role} by ${actor.id}`);
    return { message: "Role updated", user: toPublicUser(changed.after) };
}
