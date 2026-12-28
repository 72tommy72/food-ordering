import mongoose, { Document, Model, Schema, model } from "mongoose";
import { LANGUAGES, Language } from "../../common/i18n/arabic";

/**
 * Every role the platform knows.
 *
 *  - customer: orders food. What every registration creates.
 *  - vendor:   owns restaurants and runs their branches, menus and orders.
 *  - driver:   delivers the orders an operator assigns to them.
 *  - admin:    operates the whole platform.
 *
 * Only an administrator can move an account between the first three, and no
 * request can make anyone an administrator - see `GRANTABLE_ROLES`.
 */
export type UserRole = "customer" | "vendor" | "driver" | "admin";
export const USER_ROLES: readonly UserRole[] = ["customer", "vendor", "driver", "admin"];

export interface IUser extends Document {
    userName: string;
    email: string;
    /** bcrypt hash. `select: false` - never loaded unless explicitly asked for. */
    password: string;
    isConfirmed: boolean;
    role: UserRole;
    phone?: string;
    address?: string;
    /** The language the platform writes to this person in (notifications, pushes). */
    language?: Language;
    /** Folded from the ratings restaurants and drivers gave this person's orders. */
    ratingAverage?: number;
    ratingCount?: number;
    /** Legacy: a plain activation code from before per-registration codes. Still honoured once. */
    activationCode?: string;
    /**
     * One entry per registration attempt on a not-yet-confirmed email: the
     * DIGEST of the code emailed for that attempt, and the password and name
     * submitted with it. Activating with a code applies exactly the
     * credentials that code was issued for - so whoever registered a pending
     * email first cannot have their password applied by the owner's click.
     */
    pendingRegistrations?: Array<{ codeDigest: string; password: string; userName: string; referredBy?: mongoose.Types.ObjectId; createdAt: Date }>;
    /** SHA-256 digest of the 6-digit reset code - never the code itself. */
    forgetCode?: string;
    forgetCodeExpiresAt?: Date;
    /** Wrong guesses against the current reset code; the code dies at the limit. */
    forgetAttempts?: number;
    /** This person's invitation code (created the first time they open their wallet). */
    referralCode?: string;
    /** Who invited them, from the code given at registration. */
    referredBy?: mongoose.Types.ObjectId;
    /** Set when the invitation paid off (their first delivered order). */
    referralRewardedAt?: Date;
    /** Set when the account was deleted: its personal data is gone, its orders and ledger stay. */
    deletedAt?: Date;
    /** SHA-256 digest of the 6-digit code emailed to confirm a deletion requested from the web. */
    deletionCode?: string;
    deletionCodeExpiresAt?: Date;
    deletionAttempts?: number;
    /** When `phone` was proven by a code sent to it. Cleared when the phone changes. */
    phoneVerifiedAt?: Date;
    /** The verified number itself - unique, so one number proves one account. */
    verifiedPhone?: string;
    /** SHA-256 digest of the 6-digit code texted to `phoneCodeFor`. */
    phoneCode?: string;
    phoneCodeFor?: string;
    phoneCodeExpiresAt?: Date;
    phoneCodeAttempts?: number;
    /** When codes were sent lately - the send limit counts these. */
    phoneCodeSends?: Date[];
    /** False for an account created by Google/Apple sign-in that never set a password. */
    hasPassword?: boolean;
    /** Google / Apple identities linked to this account. */
    socialAccounts?: Array<{ provider: SocialProvider; subject: string; email?: string; linkedAt: Date }>;
    /** `provider:subject` of each linked identity - unique, so one identity signs in to one account. */
    socialKeys?: string[];
    /** Order updates by SMS (when the platform texts them): the person can switch them off. */
    smsNotifications?: boolean;
    /** An email change waiting for the code sent to the NEW address: its digest, the address, expiry and guesses. */
    emailChangeTo?: string;
    emailChangeCode?: string;
    emailChangeExpiresAt?: Date;
    emailChangeAttempts?: number;
    createdAt: Date;
    updatedAt: Date;
}

export type SocialProvider = "google" | "apple";
export const SOCIAL_PROVIDERS: readonly SocialProvider[] = ["google", "apple"];

const userSchema = new Schema<IUser>(
    {
        userName: {
            type: String,
            required: [true, "Username is required"],
            trim: true,
            minlength: [3, "Username must be at least 3 characters"],
            maxlength: [20, "Username cannot exceed 20 characters"],
        },
        email: {
            type: String,
            required: [true, "Email is required"],
            unique: true,
            lowercase: true,
            trim: true,
        },
        password: {
            type: String,
            required: [true, "Password is required"],
            // SEC-01: excluded from every query unless a caller opts in with .select("+password")
            select: false,
        },
        isConfirmed: { type: Boolean, default: false },
        role: { type: String, enum: USER_ROLES, default: "customer", index: true },
        phone: { type: String, trim: true },
        address: { type: String, trim: true },
        language: { type: String, enum: LANGUAGES, default: "en" },
        ratingAverage: { type: Number, min: 0, max: 5, default: 0 },
        ratingCount: { type: Number, min: 0, default: 0 },

        activationCode: { type: String, index: true, select: false },
        pendingRegistrations: {
            type: [
                new Schema(
                    {
                        codeDigest: { type: String, required: true },
                        password: { type: String, required: true },
                        userName: { type: String, required: true },
                        // The invitation code given with THIS registration - applied only by its own activation.
                        referredBy: { type: Schema.Types.ObjectId },
                        createdAt: { type: Date, required: true },
                    },
                    { _id: false }
                ),
            ],
            select: false,
            default: undefined,
        },
        // Looked up by email, never by code, so no index.
        forgetCode: { type: String, select: false },
        forgetCodeExpiresAt: { type: Date, select: false },
        forgetAttempts: { type: Number, select: false },
        referralCode: { type: String, unique: true, sparse: true, uppercase: true, trim: true },
        referredBy: { type: Schema.Types.ObjectId, ref: "User" },
        referralRewardedAt: { type: Date },
        deletedAt: { type: Date },
        deletionCode: { type: String, select: false },
        deletionCodeExpiresAt: { type: Date, select: false },
        deletionAttempts: { type: Number, select: false },
        phoneVerifiedAt: { type: Date },
        verifiedPhone: { type: String, unique: true, sparse: true },
        phoneCode: { type: String, select: false },
        phoneCodeFor: { type: String, select: false },
        phoneCodeExpiresAt: { type: Date, select: false },
        phoneCodeAttempts: { type: Number, select: false },
        phoneCodeSends: { type: [Date], select: false, default: undefined },
        hasPassword: { type: Boolean, default: true },
        socialAccounts: {
            type: [
                new Schema(
                    {
                        provider: { type: String, enum: SOCIAL_PROVIDERS, required: true },
                        subject: { type: String, required: true },
                        email: { type: String, lowercase: true, trim: true },
                        linkedAt: { type: Date, required: true },
                    },
                    { _id: false }
                ),
            ],
            default: undefined,
        },
        socialKeys: { type: [String], default: undefined, index: { unique: true, sparse: true } },
        smsNotifications: { type: Boolean, default: true },
        emailChangeTo: { type: String, select: false, lowercase: true, trim: true },
        emailChangeCode: { type: String, select: false },
        emailChangeExpiresAt: { type: Date, select: false },
        emailChangeAttempts: { type: Number, select: false },
    },
    {
        timestamps: true,
        toJSON: {
            transform(_doc, ret: Record<string, unknown>) {
                // Defence in depth: even if something selects them, they never leave the process.
                delete ret.password;
                delete ret.activationCode;
                delete ret.pendingRegistrations;
                delete ret.forgetCode;
                delete ret.forgetCodeExpiresAt;
                delete ret.forgetAttempts;
                delete ret.deletionCode;
                delete ret.deletionCodeExpiresAt;
                delete ret.deletionAttempts;
                delete ret.phoneCode;
                delete ret.phoneCodeFor;
                delete ret.phoneCodeExpiresAt;
                delete ret.phoneCodeAttempts;
                delete ret.phoneCodeSends;
                delete ret.emailChangeTo;
                delete ret.emailChangeCode;
                delete ret.emailChangeExpiresAt;
                delete ret.emailChangeAttempts;
                delete ret.__v;
                return ret;
            },
        },
    }
);

export const User: Model<IUser> =
    (mongoose.models.User as Model<IUser>) || model<IUser>("User", userSchema);

export { userSchema };
