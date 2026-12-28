import bcrypt from "bcryptjs";
import crypto from "crypto";
import { authRepository } from "./auth.repository";
import { toPublicUser } from "./auth.mapper";
import { PublicUser } from "./auth.types";
import { deviceRepository } from "../Notification/device.repository";
import { disconnectUser } from "../Realtime/realtime.hub";
import { recordAudit } from "../Audit/audit.service";
import { AppError } from "../../common/errors/app-error";
import { digestsMatch, sha256Hex } from "../../common/security/hash";
import { emailChangeCodeEmail, emailChangedNotice } from "../../utils/emailTemplates";
import { sendEmail } from "../../utils/sendEmail";
import logger from "../../utils/logger";

/**
 * Changing the account's email: a 6-digit code goes to the NEW address
 * (proving the person owns it), and sending it back moves the account. The
 * old address is told afterwards, and every other session is signed out.
 * Only the code's digest is stored; it lives 10 minutes and takes 5 guesses,
 * each counted before it is compared.
 */

export const EMAIL_CODE_TTL_MS = 10 * 60_000;
export const MAX_EMAIL_CODE_ATTEMPTS = 5;

const TAKEN = () => AppError.conflict("An account with this email already exists", "EMAIL_TAKEN");

/** "amina@example.com" -> "a****@example.com", HTML-safe. */
export function maskEmail(email: string): string {
    const [local, domain] = email.split("@");
    const masked = `${local.slice(0, 1)}${"*".repeat(Math.max(3, local.length - 1))}@${domain ?? ""}`;
    return masked.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export async function requestEmailChange(userId: string, input: { newEmail: string; password?: string }): Promise<{ message: string; sentTo: string; expiresInSeconds: number }> {
    const user = await authRepository.findByIdWithPassword(userId);
    if (!user || user.deletedAt) throw AppError.unauthorized("User no longer exists", "USER_NOT_FOUND");
    if (user.hasPassword !== false && !(input.password && (await bcrypt.compare(input.password, user.password)))) {
        throw AppError.badRequest("Your password is not correct", "INVALID_CURRENT_PASSWORD");
    }
    const to = input.newEmail.trim().toLowerCase();
    if (to === user.email) throw AppError.conflict("This is already your email", "SAME_EMAIL");
    if (await authRepository.findByEmail(to)) throw TAKEN();

    const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
    await authRepository.saveEmailChange(userId, { to, digest: sha256Hex(code), expiresAt: new Date(Date.now() + EMAIL_CODE_TTL_MS) });
    const mail = emailChangeCodeEmail(code, user.language ?? "en");
    if (!(await sendEmail({ to, subject: mail.subject, html: mail.html }))) {
        throw new AppError("Could not send the email, please try again later", 502, "EMAIL_SEND_FAILED");
    }
    logger.info(`Email change code sent for user ${userId}`);
    return { message: "We sent a code to the new address", sentTo: maskEmail(to), expiresInSeconds: EMAIL_CODE_TTL_MS / 1000 };
}

export async function confirmEmailChange(userId: string, code: string, currentTokenDigest?: string): Promise<{ message: string; user: PublicUser }> {
    const invalid = () => AppError.badRequest("Invalid or expired code", "INVALID_CODE");
    const pending = await authRepository.findEmailChange(userId);
    if (!pending?.emailChangeTo) throw invalid();
    if ((pending.emailChangeAttempts ?? 0) >= MAX_EMAIL_CODE_ATTEMPTS) throw AppError.badRequest("Too many wrong codes. Request a new one.", "TOO_MANY_ATTEMPTS");

    // The guess is counted before it is compared.
    const current = await authRepository.takeEmailChangeAttempt(userId, MAX_EMAIL_CODE_ATTEMPTS);
    if (!current) {
        const now = await authRepository.findEmailChange(userId);
        throw (now?.emailChangeAttempts ?? 0) >= MAX_EMAIL_CODE_ATTEMPTS ? AppError.badRequest("Too many wrong codes. Request a new one.", "TOO_MANY_ATTEMPTS") : invalid();
    }
    const digest = sha256Hex(code);
    if (!digestsMatch(digest, current.emailChangeCode)) throw invalid();

    const before = await authRepository.findById(userId);
    const changed = await authRepository.applyEmailChange(userId, digest, current.emailChangeTo);
    if (changed === "taken") throw TAKEN();
    if (!changed) throw invalid();

    // Every other session ends: whoever changed the address keeps this one.
    if (currentTokenDigest) {
        await authRepository.invalidateOtherSessions(userId, currentTokenDigest);
        await deviceRepository.removeAllButSession(userId, currentTokenDigest);
        await disconnectUser(userId, { keepDigest: currentTokenDigest });
    }
    await recordAudit({ id: userId, role: changed.role }, "user.email.change", "user", userId, ["email"]);
    if (before?.email) {
        const notice = emailChangedNotice(maskEmail(changed.email), changed.language ?? "en");
        const sent = await sendEmail({ to: before.email, subject: notice.subject, html: notice.html });
        if (!sent) logger.warn(`Could not tell user ${userId}'s previous address about the email change`);
    }
    logger.info(`Email changed for user ${userId}`);
    return { message: "Your email was changed", user: toPublicUser(changed) };
}
