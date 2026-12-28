import { FilterQuery, Types } from "mongoose";
import { sha256Hex } from "../../common/security/hash";
import { IUser, SocialProvider, User, UserRole } from "./auth.model";
import { Token } from "../../models/token.model";
import { ListUsersQuery, ProfileAttributes } from "./auth.types";
import { Page, PaginationParams, buildPaginationMeta, skipFor } from "../../common/http/pagination";
import { containsPattern } from "../Search/search.query";

/**
 * The only Auth layer that talks to Mongoose.
 *
 * It owns two collections:
 *
 *  - `users` is entirely Auth's;
 *  - `tokens` is shared. Every WRITE to it is Auth's - login records a session,
 *    logout and a password change revoke them. The single READ, the session
 *    lookup, stays in `authentication.middleware.ts`: it runs on every protected
 *    request in every module.
 *
 * Secrets arrive here already digested. The service hashes session tokens and
 * reset codes (`common/security/hash.ts`); this layer stores and compares what
 * it is given and never sees a raw secret.
 *
 * Reads are `.lean()`, so no Mongoose document leaves this file.
 */

export interface AuthUserRecord {
    _id: Types.ObjectId;
    userName: string;
    email: string;
    isConfirmed: boolean;
    role: UserRole;
    phone?: string;
    address?: string;
    language?: "en" | "ar";
    referralCode?: string;
    referredBy?: Types.ObjectId;
    referralRewardedAt?: Date;
    deletedAt?: Date;
    phoneVerifiedAt?: Date;
    verifiedPhone?: string;
    hasPassword?: boolean;
    socialAccounts?: Array<{ provider: SocialProvider; subject: string; email?: string; linkedAt: Date }>;
    smsNotifications?: boolean;
    createdAt: Date;
    updatedAt: Date;
}

/** Only phone verification asks for these. */
export interface AuthUserWithPhoneCode extends AuthUserRecord {
    phoneCode?: string;
    phoneCodeFor?: string;
    phoneCodeExpiresAt?: Date;
    phoneCodeAttempts?: number;
    phoneCodeSends?: Date[];
}

/** Only login and change-password ask for this, and only to compare a hash. */
export interface AuthUserWithPassword extends AuthUserRecord {
    password: string;
}

/** Only reset-password asks for these, and only to validate the code. */
export interface AuthUserWithResetCode extends AuthUserRecord {
    forgetCode?: string;
    forgetCodeExpiresAt?: Date;
    forgetAttempts?: number;
}

export interface RegisterAttributes {
    userName: string;
    email: string;
    /** Already hashed by the service - hashing is a business decision, not a query. */
    password: string;
    activationCode: string;
    language?: "en" | "ar";
    /** The account whose invitation code was given. */
    referredBy?: string;
}

/** What registration hands back: the account and the code to email. */
export interface RegistrationRecord {
    user: AuthUserRecord;
    activationCode: string;
    /** False when an unconfirmed account already existed and was left as it was. */
    created: boolean;
}

/** How many unconfirmed registration attempts on one email are remembered. */
const MAX_PENDING_REGISTRATIONS = 5;

const asUser = (doc: unknown): AuthUserRecord => doc as AuthUserRecord;
const asUsers = (docs: unknown[]): AuthUserRecord[] => docs as AuthUserRecord[];
const asUserWithPassword = (doc: unknown): AuthUserWithPassword => doc as AuthUserWithPassword;
const asUserWithResetCode = (doc: unknown): AuthUserWithResetCode => doc as AuthUserWithResetCode;

const oid = (value: Types.ObjectId | string) => new Types.ObjectId(String(value));

/** A reset code is spendable while it exists and has attempts left. */
const attemptsLeft = (max: number): FilterQuery<IUser> => ({
    $or: [{ forgetAttempts: { $lt: max } }, { forgetAttempts: { $exists: false } }],
});

const EMAIL_CHANGE_FIELDS = { emailChangeTo: 1, emailChangeCode: 1, emailChangeExpiresAt: 1, emailChangeAttempts: 1 } as const;
const PHONE_CODE_FIELDS = { phoneCode: 1, phoneCodeFor: 1, phoneCodeExpiresAt: 1, phoneCodeAttempts: 1, phoneCodeSends: 1 } as const;
const RESET_FIELDS = { forgetCode: 1, forgetCodeExpiresAt: 1, forgetAttempts: 1 } as const;

export const authRepository = {
    /** Folds the ratings this person received (as a customer) into their profile. */
    async setRating(userId: Types.ObjectId | string, average: number, count: number): Promise<void> {
        await User.updateOne({ _id: oid(userId) }, { $set: { ratingAverage: Math.round(average * 100) / 100, ratingCount: count } });
    },

    /* ----------------------------------------------------------------- User */

    async findById(id: Types.ObjectId | string): Promise<AuthUserRecord | null> {
        if (!Types.ObjectId.isValid(String(id))) return null;
        const found = await User.findById(oid(id)).lean();
        return found ? asUser(found) : null;
    },

    /** Several accounts in one read - names and phones for order lists. */
    async findManyByIds(ids: Array<Types.ObjectId | string>): Promise<AuthUserRecord[]> {
        const valid = ids.map(String).filter((id) => Types.ObjectId.isValid(id));
        if (valid.length === 0) return [];
        return asUsers(await User.find({ _id: { $in: valid.map(oid) } }).lean());
    },

    /** Plain lookup. Sensitive fields are `select: false`, so none of them load. */
    async findByEmail(email: string): Promise<AuthUserRecord | null> {
        const found = await User.findOne({ email }).lean();
        return found ? asUser(found) : null;
    },

    /** Login's lookup. The hash is opt-in on the schema and is requested here only. */
    async findByEmailWithPassword(email: string): Promise<AuthUserWithPassword | null> {
        const found = await User.findOne({ email }).select("+password").lean();
        return found ? asUserWithPassword(found) : null;
    },

    /** Change-password's lookup: the caller is already authenticated by id. */
    async findByIdWithPassword(id: Types.ObjectId | string): Promise<AuthUserWithPassword | null> {
        const found = await User.findById(oid(id)).select("+password").lean();
        return found ? asUserWithPassword(found) : null;
    },

    /** Reset-password's lookup, with the code, its expiry and its attempt count opted in. */
    async findByEmailWithResetCode(email: string): Promise<AuthUserWithResetCode | null> {
        const found = await User.findOne({ email })
            .select("+forgetCode +forgetCodeExpiresAt +forgetAttempts")
            .lean();
        return found ? asUserWithResetCode(found) : null;
    },

    /**
     * Registration's write.
     *
     * Every registration on a not-yet-confirmed email records its OWN code
     * (as a digest) together with the password and name submitted with it; the
     * account's current credentials are not touched. Activation later applies
     * the credentials bound to the code that was used. So:
     *
     *  - someone who registers a stranger's email first cannot get their
     *    password applied when the owner registers and clicks the owner's link
     *    (the defect of keeping the first registrant's credentials);
     *  - someone who registers a pending email second cannot replace the
     *    owner's password either (the defect of overwriting on re-registration).
     *
     * The last five attempts are kept. The confirmed-account rule (409) is a
     * business decision and stays in the service.
     */
    async createOrResendUnconfirmed(attributes: RegisterAttributes): Promise<RegistrationRecord> {
        const { userName, email, password, activationCode, language, referredBy } = attributes;
        // The invitation travels with its registration: whoever activates applies only their own.
        const entry = { codeDigest: sha256Hex(activationCode), password, userName, ...(referredBy ? { referredBy: oid(referredBy) } : {}), createdAt: new Date() };
        const existing = await User.findOne({ email }).select("+pendingRegistrations");

        if (!existing) {
            const user = await new User({
                userName,
                email,
                password,
                pendingRegistrations: [entry],
                ...(language ? { language } : {}),
            }).save();
            return { user: asUser(user.toJSON()), activationCode, created: true };
        }

        const pending = [...(existing.pendingRegistrations ?? []).map((p) => ({ ...p })), entry].slice(-MAX_PENDING_REGISTRATIONS);
        await User.updateOne({ _id: existing._id, isConfirmed: false }, { $set: { pendingRegistrations: pending } });
        return { user: { ...asUser(existing.toJSON()), userName }, activationCode, created: false };
    },

    /**
     * Activation is a single conditional update, so a code cannot be spent
     * twice: the pending entries are removed in the same operation that flips
     * the flag and applies the credentials that code was issued for.
     */
    async activateByCode(activationCode: string): Promise<AuthUserRecord | null> {
        const digest = sha256Hex(activationCode);
        const holder = await User.findOne({ "pendingRegistrations.codeDigest": digest, isConfirmed: false }).select("+pendingRegistrations").lean();
        const entry = holder?.pendingRegistrations?.find((p) => p.codeDigest === digest);
        if (holder && entry) {
            const user = await User.findOneAndUpdate(
                { _id: holder._id, isConfirmed: false, "pendingRegistrations.codeDigest": digest },
                {
                    $set: { isConfirmed: true, password: entry.password, userName: entry.userName, ...(entry.referredBy ? { referredBy: entry.referredBy } : {}) },
                    $unset: { pendingRegistrations: 1, activationCode: 1, ...(entry.referredBy ? {} : { referredBy: 1 }) },
                },
                { new: true }
            ).lean();
            return user ? asUser(user) : null;
        }

        // A plain code issued before per-registration codes existed.
        const legacy = await User.findOneAndUpdate(
            { activationCode },
            { $set: { isConfirmed: true }, $unset: { activationCode: 1, pendingRegistrations: 1 } },
            { new: true }
        ).lean();
        return legacy ? asUser(legacy) : null;
    },

    /** Stores a fresh reset-code digest, its expiry, and a zeroed attempt count. */
    async savePasswordReset(userId: Types.ObjectId, codeDigest: string, expiresAt: Date): Promise<void> {
        await User.updateOne(
            { _id: userId },
            { $set: { forgetCode: codeDigest, forgetCodeExpiresAt: expiresAt, forgetAttempts: 0 } }
        );
    },

    /**
     * Spends a reset code and sets the new password in ONE conditional write.
     *
     * The filter carries the whole rule - right digest, not expired, attempts
     * left - so two simultaneous correct guesses cannot both change the
     * password, and a code that was exhausted a moment ago cannot be used.
     */
    async consumeResetCode(
        userId: Types.ObjectId,
        codeDigest: string,
        maxAttempts: number,
        hashedPassword: string
    ): Promise<boolean> {
        const result = await User.updateOne(
            {
                _id: userId,
                forgetCode: codeDigest,
                forgetCodeExpiresAt: { $gt: new Date() },
                ...attemptsLeft(maxAttempts),
            },
            { $set: { password: hashedPassword, hasPassword: true }, $unset: RESET_FIELDS }
        );
        return result.modifiedCount > 0;
    },

    /**
     * Counts one wrong guess. When the count reaches the limit the code is
     * removed in a second write, so it can never be guessed again - the caller
     * must request a new one. Returns the attempts left (0 means "now dead").
     */
    async recordFailedResetAttempt(userId: Types.ObjectId, maxAttempts: number): Promise<number> {
        const bumped = await User.findOneAndUpdate(
            { _id: userId, forgetCode: { $exists: true }, ...attemptsLeft(maxAttempts) },
            { $inc: { forgetAttempts: 1 } },
            { new: true, projection: { forgetAttempts: 1 } }
        ).lean();

        const used = (bumped as { forgetAttempts?: number } | null)?.forgetAttempts ?? maxAttempts;
        if (used >= maxAttempts) {
            await User.updateOne({ _id: userId }, { $unset: RESET_FIELDS });
            return 0;
        }
        return maxAttempts - used;
    },

    /* ------------------------------------------------------------ referrals */

    async findByReferralCode(code: string): Promise<AuthUserRecord | null> {
        return (await User.findOne({ referralCode: code.trim().toUpperCase(), deletedAt: { $exists: false } }).lean()) as AuthUserRecord | null;
    },

    /** Gives the account a code if it has none; a collision (vanishingly rare) is retried by the caller. */
    async setReferralCodeIfMissing(userId: Types.ObjectId | string, code: string): Promise<string | null> {
        try {
            const updated = await User.findOneAndUpdate({ _id: oid(userId), referralCode: { $exists: false } }, { $set: { referralCode: code } }, { new: true }).lean();
            if (updated) return code;
            return ((await User.findById(oid(userId)).select("referralCode").lean()) as { referralCode?: string } | null)?.referralCode ?? null;
        } catch (error) {
            if ((error as { code?: number }).code === 11000) return null;
            throw error;
        }
    },

    /** Everyone who joined with this person's invitation code, newest first. */
    async listReferred(inviterId: Types.ObjectId | string): Promise<Array<{ _id: Types.ObjectId; userName: string; createdAt: Date; referralRewardedAt?: Date }>> {
        return (await User.find({ referredBy: oid(inviterId), isConfirmed: true, deletedAt: { $exists: false } })
            .select("userName createdAt referralRewardedAt")
            .sort({ createdAt: -1 })
            .limit(100)
            .lean()) as Array<{ _id: Types.ObjectId; userName: string; createdAt: Date; referralRewardedAt?: Date }>;
    },

    /** Marks the invitation paid - once: the filter refuses a second time. */
    async markReferralRewarded(userId: Types.ObjectId | string): Promise<boolean> {
        const res = await User.updateOne({ _id: oid(userId), referredBy: { $exists: true }, referralRewardedAt: { $exists: false } }, { $set: { referralRewardedAt: new Date() } });
        return res.modifiedCount > 0;
    },

    /* ------------------------------------------------------------ deletion */

    async findByEmailWithDeletionCode(email: string): Promise<(AuthUserRecord & { deletionCode?: string; deletionCodeExpiresAt?: Date }) | null> {
        const found = await User.findOne({ email, deletedAt: { $exists: false } })
            .select("+deletionCode +deletionCodeExpiresAt +deletionAttempts")
            .lean();
        return found as (AuthUserRecord & { deletionCode?: string; deletionCodeExpiresAt?: Date }) | null;
    },

    async saveDeletionCode(userId: Types.ObjectId | string, codeDigest: string, expiresAt: Date): Promise<void> {
        await User.updateOne({ _id: oid(userId) }, { $set: { deletionCode: codeDigest, deletionCodeExpiresAt: expiresAt, deletionAttempts: 0 } });
    },

    /** Spends a deletion code in one conditional write: right digest, not expired, attempts left. */
    async consumeDeletionCode(userId: Types.ObjectId | string, codeDigest: string, maxAttempts: number): Promise<boolean> {
        const result = await User.updateOne(
            {
                _id: oid(userId),
                deletionCode: codeDigest,
                deletionCodeExpiresAt: { $gt: new Date() },
                $or: [{ deletionAttempts: { $lt: maxAttempts } }, { deletionAttempts: { $exists: false } }],
            },
            { $unset: { deletionCode: 1, deletionCodeExpiresAt: 1, deletionAttempts: 1 } }
        );
        return result.modifiedCount > 0;
    },

    /** One wrong guess; at the limit the code is removed. Returns the attempts left. */
    async recordFailedDeletionAttempt(userId: Types.ObjectId | string, maxAttempts: number): Promise<number> {
        const bumped = await User.findOneAndUpdate(
            { _id: oid(userId), deletionCode: { $exists: true } },
            { $inc: { deletionAttempts: 1 } },
            { new: true, projection: { deletionAttempts: 1 } }
        ).lean();
        const used = (bumped as { deletionAttempts?: number } | null)?.deletionAttempts ?? maxAttempts;
        if (used >= maxAttempts) {
            await User.updateOne({ _id: oid(userId) }, { $unset: { deletionCode: 1, deletionCodeExpiresAt: 1, deletionAttempts: 1 } });
            return 0;
        }
        return maxAttempts - used;
    },

    /**
     * Removes everything that identifies the person and marks the account
     * deleted, in one write. The document stays - orders, reviews and the
     * ledger point at it - but nothing on it is theirs any more.
     */
    async anonymise(userId: Types.ObjectId | string, replacement: { userName: string; email: string; password: string }): Promise<boolean> {
        const result = await User.updateOne(
            { _id: oid(userId), deletedAt: { $exists: false } },
            {
                $set: { ...replacement, isConfirmed: false, deletedAt: new Date() },
                $unset: {
                    phone: 1,
                    address: 1,
                    activationCode: 1,
                    pendingRegistrations: 1,
                    ...RESET_FIELDS,
                    deletionCode: 1,
                    deletionCodeExpiresAt: 1,
                    deletionAttempts: 1,
                    ...PHONE_CODE_FIELDS,
                    ...EMAIL_CHANGE_FIELDS,
                    phoneVerifiedAt: 1,
                    verifiedPhone: 1,
                    socialAccounts: 1,
                    socialKeys: 1,
                },
            }
        );
        return result.modifiedCount > 0;
    },

    /** Replaces the hash (authenticated change) and drops any outstanding reset code. */
    async applyNewPassword(userId: Types.ObjectId | string, hashedPassword: string): Promise<void> {
        await User.updateOne({ _id: oid(userId) }, { $set: { password: hashedPassword, hasPassword: true }, $unset: RESET_FIELDS });
    },

    /**
     * The caller's own editable fields. Only keys actually supplied are written.
     * `clearVerifiedPhone` drops the proof when the number changed.
     */
    async updateProfile(userId: Types.ObjectId | string, attributes: ProfileAttributes, clearVerifiedPhone = false): Promise<AuthUserRecord | null> {
        const updated = await User.findOneAndUpdate(
            { _id: oid(userId) },
            { $set: attributes, ...(clearVerifiedPhone ? { $unset: { phoneVerifiedAt: 1, verifiedPhone: 1 } } : {}) },
            { new: true, runValidators: true }
        ).lean();
        return updated ? asUser(updated) : null;
    },

    /* --------------------------------------------------------- Google / Apple */

    async findBySocialKey(key: string): Promise<AuthUserRecord | null> {
        const found = await User.findOne({ socialKeys: key, deletedAt: { $exists: false } }).lean();
        return found ? asUser(found) : null;
    },

    /** Adds an identity to an account (read-modify-write; a key already on it is left alone). */
    async linkSocial(userId: Types.ObjectId | string, account: { provider: SocialProvider; subject: string; email?: string }): Promise<AuthUserRecord | "taken" | null> {
        const user = await User.findById(oid(userId)).lean();
        if (!user || user.deletedAt) return null;
        const key = `${account.provider}:${account.subject}`;
        if ((user.socialKeys ?? []).includes(key)) return asUser(user);
        try {
            const updated = await User.findOneAndUpdate(
                { _id: user._id },
                {
                    $set: {
                        socialAccounts: [...(user.socialAccounts ?? []), { ...account, linkedAt: new Date() }],
                        socialKeys: [...(user.socialKeys ?? []), key],
                    },
                },
                { new: true }
            ).lean();
            return updated ? asUser(updated) : null;
        } catch (error) {
            if ((error as { code?: number }).code === 11000) return "taken";
            throw error;
        }
    },

    async unlinkSocial(userId: Types.ObjectId | string, provider: SocialProvider): Promise<AuthUserRecord | null> {
        const user = await User.findById(oid(userId)).lean();
        if (!user) return null;
        const keep = (user.socialAccounts ?? []).filter((a) => a.provider !== provider);
        const updated = await User.findOneAndUpdate(
            { _id: user._id },
            keep.length
                ? { $set: { socialAccounts: keep, socialKeys: keep.map((a) => `${a.provider}:${a.subject}`) } }
                : { $unset: { socialAccounts: 1, socialKeys: 1 } },
            { new: true }
        ).lean();
        return updated ? asUser(updated) : null;
    },

    /** A new account made by a Google/Apple sign-in: confirmed (the provider vouched for the email), no password of its own. */
    async createSocialUser(attributes: { userName: string; email: string; password: string; language?: "en" | "ar"; account: { provider: SocialProvider; subject: string; email?: string } }): Promise<AuthUserRecord | "taken"> {
        try {
            const user = await new User({
                userName: attributes.userName,
                email: attributes.email,
                password: attributes.password,
                isConfirmed: true,
                hasPassword: false,
                ...(attributes.language ? { language: attributes.language } : {}),
                socialAccounts: [{ ...attributes.account, linkedAt: new Date() }],
                socialKeys: [`${attributes.account.provider}:${attributes.account.subject}`],
            }).save();
            return asUser(user.toJSON());
        } catch (error) {
            if ((error as { code?: number }).code === 11000) return "taken";
            throw error;
        }
    },

    /**
     * An address someone registered but never confirmed, now proven by its
     * owner through Google/Apple: the pending registrations (and whatever
     * password they carried) are thrown away, and the owner gets the account.
     */
    async claimUnconfirmedBySocial(
        userId: Types.ObjectId | string,
        password: string,
        userName: string,
        account: { provider: SocialProvider; subject: string; email?: string }
    ): Promise<AuthUserRecord | null> {
        // Nothing the unconfirmed registrations chose survives: not their password, name or invitation.
        const updated = await User.findOneAndUpdate(
            { _id: oid(userId), isConfirmed: false, deletedAt: { $exists: false } },
            {
                $set: {
                    isConfirmed: true,
                    hasPassword: false,
                    password,
                    userName,
                    socialAccounts: [{ ...account, linkedAt: new Date() }],
                    socialKeys: [`${account.provider}:${account.subject}`],
                },
                $unset: { pendingRegistrations: 1, activationCode: 1, referredBy: 1, ...RESET_FIELDS },
            },
            { new: true }
        ).lean();
        return updated ? asUser(updated) : null;
    },

    /* ------------------------------------------------------------ Email change */

    async saveEmailChange(userId: Types.ObjectId | string, change: { to: string; digest: string; expiresAt: Date }): Promise<void> {
        await User.updateOne(
            { _id: oid(userId) },
            { $set: { emailChangeTo: change.to, emailChangeCode: change.digest, emailChangeExpiresAt: change.expiresAt, emailChangeAttempts: 0 } }
        );
    },

    /** Takes one guess before it is compared (parallel guesses cannot pass the limit); null when none is left. */
    async takeEmailChangeAttempt(userId: Types.ObjectId | string, max: number): Promise<{ emailChangeTo: string; emailChangeCode: string } | null> {
        const taken = await User.findOneAndUpdate(
            { _id: oid(userId), emailChangeCode: { $exists: true }, emailChangeExpiresAt: { $gt: new Date() }, emailChangeAttempts: { $lt: max } },
            { $inc: { emailChangeAttempts: 1 } },
            { new: true }
        )
            .select("+emailChangeTo +emailChangeCode")
            .lean();
        return taken?.emailChangeCode && taken.emailChangeTo ? { emailChangeTo: taken.emailChangeTo, emailChangeCode: taken.emailChangeCode } : null;
    },

    async findEmailChange(userId: Types.ObjectId | string): Promise<{ emailChangeTo?: string; emailChangeAttempts?: number } | null> {
        return (await User.findById(oid(userId)).select("+emailChangeTo +emailChangeAttempts").lean()) as { emailChangeTo?: string; emailChangeAttempts?: number } | null;
    },

    /** Spends the code and moves the account to the new address. "taken" when someone registered it meanwhile. */
    async applyEmailChange(userId: Types.ObjectId | string, digest: string, to: string): Promise<AuthUserRecord | "taken" | null> {
        try {
            const updated = await User.findOneAndUpdate(
                { _id: oid(userId), emailChangeCode: digest, emailChangeTo: to, emailChangeExpiresAt: { $gt: new Date() } },
                { $set: { email: to }, $unset: EMAIL_CHANGE_FIELDS },
                { new: true }
            ).lean();
            return updated ? asUser(updated) : null;
        } catch (error) {
            if ((error as { code?: number }).code === 11000) return "taken";
            throw error;
        }
    },

    /* ------------------------------------------------------ Phone verification */

    async findByIdWithPhoneCode(userId: Types.ObjectId | string): Promise<AuthUserWithPhoneCode | null> {
        const found = await User.findById(oid(userId)).select("+phoneCode +phoneCodeFor +phoneCodeExpiresAt +phoneCodeAttempts +phoneCodeSends").lean();
        return found as AuthUserWithPhoneCode | null;
    },

    /** Whether another live account already proved this number. */
    async isPhoneVerifiedElsewhere(phone: string, userId: string): Promise<boolean> {
        return (await User.exists({ verifiedPhone: phone, _id: { $ne: oid(userId) } })) !== null;
    },

    async savePhoneCode(userId: Types.ObjectId | string, code: { digest: string; phone: string; expiresAt: Date; sends: Date[] }): Promise<void> {
        await User.updateOne(
            { _id: oid(userId) },
            { $set: { phoneCode: code.digest, phoneCodeFor: code.phone, phoneCodeExpiresAt: code.expiresAt, phoneCodeAttempts: 0, phoneCodeSends: code.sends } }
        );
    },

    /**
     * Takes one guess against the current code BEFORE it is compared - in one
     * conditional write, so parallel guesses can never exceed the limit.
     * Answers the code's digest and number, or null when the code is gone,
     * expired or out of guesses.
     */
    async takePhoneAttempt(userId: Types.ObjectId | string, max: number): Promise<{ phoneCode: string; phoneCodeFor: string } | null> {
        const taken = await User.findOneAndUpdate(
            { _id: oid(userId), phoneCode: { $exists: true }, phoneCodeExpiresAt: { $gt: new Date() }, phoneCodeAttempts: { $lt: max } },
            { $inc: { phoneCodeAttempts: 1 } },
            { new: true }
        )
            .select("+phoneCode +phoneCodeFor")
            .lean();
        return taken?.phoneCode && taken.phoneCodeFor ? { phoneCode: taken.phoneCode, phoneCodeFor: taken.phoneCodeFor } : null;
    },

    /**
     * Spends the code (only if it is still the one checked) and records the
     * proof. Answers "taken" when another account proved the number first.
     */
    async markPhoneVerified(userId: Types.ObjectId | string, digest: string, phone: string): Promise<AuthUserRecord | "taken" | null> {
        try {
            const updated = await User.findOneAndUpdate(
                { _id: oid(userId), phoneCode: digest, phoneCodeFor: phone, phoneCodeExpiresAt: { $gt: new Date() } },
                { $set: { phone, verifiedPhone: phone, phoneVerifiedAt: new Date() }, $unset: { phoneCode: 1, phoneCodeFor: 1, phoneCodeExpiresAt: 1, phoneCodeAttempts: 1 } },
                { new: true }
            ).lean();
            return updated ? asUser(updated) : null;
        } catch (error) {
            if ((error as { code?: number }).code === 11000) return "taken";
            throw error;
        }
    },

    /* ------------------------------------------------------------ Directory */

    /** The account directory for administrators: filterable, searchable, paged. */
    async findPage(query: ListUsersQuery): Promise<Page<AuthUserRecord>> {
        // Deleted accounts are anonymised shells, not people: never listed.
        const filter: FilterQuery<IUser> = { deletedAt: { $exists: false } };
        if (query.role) filter.role = query.role;
        if (query.isConfirmed !== undefined) filter.isConfirmed = query.isConfirmed;
        if (query.q) {
            const pattern = containsPattern(query.q);
            filter.$or = [{ email: pattern }, { userName: pattern }];
        }

        const pagination: PaginationParams = { page: query.page, limit: query.limit };
        const [docs, total] = await Promise.all([
            User.find(filter)
                .sort({ createdAt: -1, _id: -1 })
                .skip(skipFor(pagination))
                .limit(pagination.limit)
                .lean(),
            User.countDocuments(filter),
        ]);
        return { items: asUsers(docs), meta: buildPaginationMeta(pagination, total) };
    },

    /**
     * Moves an account between the grantable roles.
     *
     * `role: { $ne: "admin" }` is in the FILTER: an administrator's account
     * simply does not match, so no request - however it is phrased - can demote
     * an administrator, and the caller learns nothing beyond "not found".
     */
    async updateRole(userId: string, role: UserRole): Promise<{ before: AuthUserRecord; after: AuthUserRecord } | null> {
        if (!Types.ObjectId.isValid(userId)) return null;
        const before = await User.findOneAndUpdate(
            { _id: oid(userId), role: { $ne: "admin" } },
            { $set: { role } },
            { new: false }
        ).lean();
        if (!before) return null;
        const after = { ...(before as AuthUserRecord), role };
        return { before: asUser(before), after: asUser(after) };
    },

    /** Existence of at least one administrator - the seed script asks before creating one. */
    async countByRole(role: UserRole): Promise<number> {
        return User.countDocuments({ role, deletedAt: { $exists: false } });
    },

    /* ---------------------------------------------------------------- Token */

    /** Records the session the middleware will validate against - by digest. */
    async recordSession(
        tokenDigest: string,
        userId: Types.ObjectId,
        agent: string | undefined,
        expiredAt: Date
    ): Promise<void> {
        await Token.create({ token: tokenDigest, user: userId, agent, expiredAt });
    },

    /** The person's open sessions (valid and unexpired), newest first. */
    async listSessions(userId: Types.ObjectId | string): Promise<Array<{ _id: Types.ObjectId; token: string; agent?: string; createdAt: Date }>> {
        return (await Token.find({ user: oid(userId), isValid: true, expiredAt: { $gt: new Date() } })
            .select("token agent createdAt")
            .sort({ createdAt: -1 })
            .limit(50)
            .lean()) as Array<{ _id: Types.ObjectId; token: string; agent?: string; createdAt: Date }>;
    },

    /** Ends one of the person's sessions by its id; false when it is not theirs. */
    async invalidateSessionById(userId: Types.ObjectId | string, sessionId: string): Promise<boolean> {
        const res = await Token.updateOne({ _id: oid(sessionId), user: oid(userId), isValid: true }, { $set: { isValid: false } });
        return res.modifiedCount > 0;
    },

    /** Logout for one device: exactly the session it was called with. */
    async invalidateSession(tokenDigest: string): Promise<void> {
        await Token.updateOne({ token: tokenDigest }, { $set: { isValid: false } });
    },

    /** Logout everywhere, and what a password reset does to every open session. */
    async invalidateAllSessions(userId: Types.ObjectId | string): Promise<void> {
        await Token.updateMany({ user: oid(userId) }, { $set: { isValid: false } });
    },

    /** A password change from a signed-in device keeps that device signed in. */
    async invalidateOtherSessions(userId: Types.ObjectId | string, keepDigest: string): Promise<void> {
        await Token.updateMany({ user: oid(userId), token: { $ne: keepDigest } }, { $set: { isValid: false } });
    },
};

export type AuthRepository = typeof authRepository;
