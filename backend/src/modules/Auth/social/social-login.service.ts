import bcrypt from "bcryptjs";
import crypto from "crypto";
import { authRepository, AuthUserRecord } from "../auth.repository";
import { issueSession } from "../auth.service";
import { toPublicUser } from "../auth.mapper";
import { PublicUser } from "../auth.types";
import { SocialProvider } from "../auth.model";
import { verifyIdToken, providerEnabled, VerifiedIdentity } from "./id-token";
import { AppError } from "../../../common/errors/app-error";
import { env } from "../../../config/env";
import logger from "../../../utils/logger";

/**
 * Sign in with Google or Apple.
 *
 *  1. The identity is already linked to an account: that account signs in.
 *  2. Otherwise, when the provider vouches for the email: the account with
 *     that email gets the identity linked and signs in. An address registered
 *     but never confirmed is taken over by its proven owner - the pending
 *     registration and its password are discarded. Administrators never sign
 *     in this way.
 *  3. Otherwise a new customer account is made - confirmed, and without a
 *     password (`hasPassword: false`) until the person sets one.
 *
 * A signed-in person can also link an identity to their account, or unlink
 * one as long as another way to sign in remains.
 */

export interface SocialSignInInput {
    idToken: string;
    nonce?: string;
    /** For a new account; otherwise derived from the email. */
    userName?: string;
    language?: "en" | "ar";
}

const randomPasswordHash = async () => bcrypt.hash(crypto.randomBytes(32).toString("hex"), env.SALT_ROUNDS);

/** A valid, probably-unique user name: the requested one, or the email's local part plus a few digits. */
function userNameFor(identity: VerifiedIdentity, requested?: string): string {
    if (requested) return requested;
    const base = (identity.email?.split("@")[0] ?? identity.name ?? "user").replace(/[^A-Za-z0-9]/g, "").slice(0, 14) || "user";
    return `${base.length < 3 ? `${base}usr` : base}${crypto.randomInt(1000, 10000)}`.slice(0, 20);
}

function assertMaySignIn(user: AuthUserRecord): void {
    if (user.role === "admin") throw AppError.forbidden("Administrators sign in with their password", "SOCIAL_NOT_ALLOWED");
}

export async function socialSignIn(
    provider: SocialProvider,
    input: SocialSignInInput,
    agent?: string
): Promise<{ message: string; token: string; user: PublicUser; created: boolean }> {
    const identity = await verifyIdToken(provider, input.idToken, input.nonce);
    const account = { provider, subject: identity.subject, ...(identity.email ? { email: identity.email } : {}) };
    const done = async (user: AuthUserRecord, created: boolean, how: string) => {
        assertMaySignIn(user);
        const token = await issueSession(user, agent);
        logger.info(`${provider} sign-in for user ${user._id} (${how})`);
        return { message: created ? "Account created" : "Login successful", token, user: toPublicUser(user), created };
    };

    // 1. Known identity.
    const linked = await authRepository.findBySocialKey(`${provider}:${identity.subject}`);
    if (linked) return done(linked, false, "linked identity");

    if (!identity.email) {
        throw new AppError("Validation failed", 422, "EMAIL_REQUIRED", [{ field: "idToken", message: "Share your email address with us to create an account" }]);
    }

    // 2. Known, proven email.
    const existing = await authRepository.findByEmail(identity.email);
    if (existing && !existing.deletedAt) {
        assertMaySignIn(existing);
        if (!existing.isConfirmed) {
            const claimed = await authRepository.claimUnconfirmedBySocial(existing._id, await randomPasswordHash(), userNameFor(identity, input.userName), account);
            if (claimed) return done(claimed, false, "claimed an unconfirmed registration");
        }
        const withIdentity = await authRepository.linkSocial(existing._id, account);
        if (withIdentity === "taken") throw AppError.conflict("This account is already linked to another profile", "SOCIAL_ACCOUNT_IN_USE");
        if (!withIdentity) throw AppError.unauthorized("This sign-in could not be completed - try again", "INVALID_SOCIAL_TOKEN");
        return done(withIdentity, false, "linked by email");
    }

    // 3. Someone new.
    const created = await authRepository.createSocialUser({
        userName: userNameFor(identity, input.userName),
        email: identity.email,
        password: await randomPasswordHash(),
        ...(input.language ? { language: input.language } : {}),
        account,
    });
    if (created === "taken") {
        // Signed in twice at once: the other request made it.
        const raced = await authRepository.findBySocialKey(`${provider}:${identity.subject}`);
        if (raced) return done(raced, false, "linked identity");
        throw AppError.conflict("This sign-in is already in progress - try again", "SOCIAL_ACCOUNT_IN_USE");
    }
    return done(created, true, "new account");
}

/** Links an identity to the signed-in account. */
export async function linkSocial(userId: string, provider: SocialProvider, input: { idToken: string; nonce?: string }): Promise<{ message: string; user: PublicUser }> {
    const identity = await verifyIdToken(provider, input.idToken, input.nonce);
    const owner = await authRepository.findBySocialKey(`${provider}:${identity.subject}`);
    if (owner && String(owner._id) !== userId) throw AppError.conflict("This profile is already linked to another account", "SOCIAL_ACCOUNT_IN_USE");
    const me = await authRepository.findById(userId);
    if (!me || me.deletedAt) throw AppError.unauthorized("User no longer exists", "USER_NOT_FOUND");
    if ((me.socialAccounts ?? []).some((a) => a.provider === provider && a.subject !== identity.subject)) {
        throw AppError.conflict(`Another ${provider} profile is already linked - unlink it first`, "SOCIAL_ALREADY_LINKED");
    }
    const updated = await authRepository.linkSocial(userId, { provider, subject: identity.subject, ...(identity.email ? { email: identity.email } : {}) });
    if (updated === "taken") throw AppError.conflict("This profile is already linked to another account", "SOCIAL_ACCOUNT_IN_USE");
    if (!updated) throw AppError.unauthorized("User no longer exists", "USER_NOT_FOUND");
    return { message: `${provider === "google" ? "Google" : "Apple"} linked`, user: toPublicUser(updated) };
}

/** Unlinks an identity - never the last way this account can sign in. */
export async function unlinkSocial(userId: string, provider: SocialProvider): Promise<{ message: string; user: PublicUser }> {
    const me = await authRepository.findById(userId);
    if (!me || me.deletedAt) throw AppError.unauthorized("User no longer exists", "USER_NOT_FOUND");
    const accounts = me.socialAccounts ?? [];
    if (!accounts.some((a) => a.provider === provider)) throw AppError.notFound(`No ${provider} profile is linked`, "SOCIAL_NOT_LINKED");
    if (me.hasPassword === false && accounts.filter((a) => a.provider !== provider).length === 0) {
        throw AppError.conflict("Set a password first - this is the only way you can sign in", "LAST_SIGN_IN_METHOD");
    }
    const updated = await authRepository.unlinkSocial(userId, provider);
    return { message: `${provider === "google" ? "Google" : "Apple"} unlinked`, user: toPublicUser(updated ?? me) };
}

/** Which providers the apps should offer. */
export function socialProviders(): { google: boolean; apple: boolean } {
    return { google: providerEnabled("google"), apple: providerEnabled("apple") };
}
