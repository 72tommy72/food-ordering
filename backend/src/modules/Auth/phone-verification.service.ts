import crypto from "crypto";
import { authRepository } from "./auth.repository";
import { toPublicUser } from "./auth.mapper";
import { PublicUser } from "./auth.types";
import { AppError } from "../../common/errors/app-error";
import { digestsMatch, sha256Hex } from "../../common/security/hash";
import { maskPhone, sendSms, smsAvailable } from "../../utils/sms";
import logger from "../../utils/logger";
import { normalizePhone } from "../../common/phone";

/**
 * Proving a phone number: a 6-digit code is texted to it, and sending the code
 * back marks the number verified on the account. A verified number belongs to
 * one account only. Only the code's digest is stored; it lives 10 minutes and
 * takes 5 wrong guesses; a new one can be asked for after a minute, at most 5
 * an hour.
 */

export const PHONE_CODE_TTL_MS = 10 * 60_000;
export const MAX_PHONE_ATTEMPTS = 5;
export const RESEND_AFTER_MS = 60_000;
export const MAX_SENDS_PER_HOUR = 5;
const HOUR = 60 * 60_000;

export { normalizePhone };

const codeText = (code: string, language: "en" | "ar" | undefined): string =>
    language === "ar" ? `كود التأكيد بتاعك ${code}. صالح لمدة 10 دقايق.` : `Your verification code is ${code}. It expires in 10 minutes.`;

export async function sendPhoneCode(userId: string, rawPhone: string): Promise<{ message: string; phone: string; expiresInSeconds: number; resendInSeconds: number }> {
    if (!smsAvailable()) throw new AppError("Phone verification is not available right now", 503, "SMS_UNAVAILABLE");
    const phone = normalizePhone(rawPhone);
    const user = await authRepository.findByIdWithPhoneCode(userId);
    if (!user || user.deletedAt) throw AppError.unauthorized("User no longer exists", "USER_NOT_FOUND");
    if (user.verifiedPhone === phone) throw AppError.conflict("This number is already verified on your account", "PHONE_ALREADY_VERIFIED");
    if (await authRepository.isPhoneVerifiedElsewhere(phone, userId)) throw AppError.conflict("This number is verified on another account", "PHONE_TAKEN");

    const now = Date.now();
    const recent = (user.phoneCodeSends ?? []).map((d) => new Date(d)).filter((d) => now - d.getTime() < HOUR);
    const last = recent.length ? Math.max(...recent.map((d) => d.getTime())) : 0;
    if (now - last < RESEND_AFTER_MS) {
        const wait = Math.ceil((RESEND_AFTER_MS - (now - last)) / 1000);
        throw new AppError(`Wait ${wait} seconds before asking for another code`, 429, "CODE_RECENTLY_SENT", [{ field: "phone", message: `retry after ${wait} seconds` }]);
    }
    if (recent.length >= MAX_SENDS_PER_HOUR) throw new AppError("Too many codes sent - try again in an hour", 429, "TOO_MANY_CODES");

    const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
    // Recorded before sending, so a failed send still counts against the limit.
    await authRepository.savePhoneCode(userId, { digest: sha256Hex(code), phone, expiresAt: new Date(now + PHONE_CODE_TTL_MS), sends: [...recent, new Date(now)] });
    if (!(await sendSms(phone, codeText(code, user.language)))) {
        throw new AppError("The code could not be sent - check the number and try again", 502, "SMS_SEND_FAILED");
    }
    logger.info(`Phone code sent to ${maskPhone(phone)} for user ${userId}`);
    return { message: "Code sent", phone: maskPhone(phone), expiresInSeconds: PHONE_CODE_TTL_MS / 1000, resendInSeconds: RESEND_AFTER_MS / 1000 };
}

export async function verifyPhoneCode(userId: string, rawPhone: string, code: string): Promise<{ message: string; user: PublicUser }> {
    const phone = normalizePhone(rawPhone);
    const user = await authRepository.findByIdWithPhoneCode(userId);
    const invalid = () => AppError.badRequest("Invalid or expired code", "INVALID_CODE");
    const exhausted = () => AppError.badRequest("Too many wrong codes. Request a new one.", "TOO_MANY_ATTEMPTS");
    if (!user || !user.phoneCode || user.phoneCodeFor !== phone) throw invalid();
    if ((user.phoneCodeAttempts ?? 0) >= MAX_PHONE_ATTEMPTS) throw exhausted();

    // The guess is counted before it is compared: parallel guesses cannot get past the limit.
    const current = await authRepository.takePhoneAttempt(userId, MAX_PHONE_ATTEMPTS);
    if (!current) {
        const now = await authRepository.findByIdWithPhoneCode(userId);
        throw (now?.phoneCodeAttempts ?? 0) >= MAX_PHONE_ATTEMPTS ? exhausted() : invalid();
    }
    const digest = sha256Hex(code);
    if (current.phoneCodeFor !== phone || !digestsMatch(digest, current.phoneCode)) throw invalid();

    const verified = await authRepository.markPhoneVerified(userId, digest, phone);
    if (verified === "taken") throw AppError.conflict("This number is verified on another account", "PHONE_TAKEN");
    if (!verified) throw invalid();
    logger.info(`Phone ${maskPhone(phone)} verified for user ${userId}`);
    return { message: "Phone number verified", user: toPublicUser(verified) };
}
