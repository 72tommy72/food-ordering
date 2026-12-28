import { INTERNATIONAL_PHONE, normalizePhone } from "../../common/phone";
import { SOCIAL_PROVIDERS } from "./auth.model";
import Joi from "joi";
import {
    ActivateInput,
    ChangePasswordInput,
    ForgetPasswordInput,
    GRANTABLE_ROLES,
    ListUsersQuery,
    LoginInput,
    RegisterInput,
    ResetPasswordInput,
    UpdateProfileInput,
    UpdateRoleInput,
} from "./auth.types";
import { USER_ROLES } from "./auth.model";
import { isValidIdObject } from "../../middlewares/validation.middleware";
import { DEFAULT_LIMIT, DEFAULT_PAGE, MAX_LIMIT } from "../../common/http/pagination";

/**
 * Only the generic parameters were added in this phase: they tie each schema to
 * the type `validatedInput<T>` reads back out of it, so a handler cannot ask for
 * a shape its schema does not produce. Every rule below is unchanged - the
 * migration is not an occasion to tighten validation.
 *
 * `confirmPassword` is intersected in rather than added to the input types: it is
 * validated here and never reaches the service, whose only interest is that the
 * two matched.
 */

/**
 * The previous config only accepted `.com` and `.net`, which rejected perfectly
 * valid addresses (.org, .io, .eg ...). The allow-list is dropped; the structural
 * check (two domain segments) is kept.
 */
const email = () => Joi.string().email({ minDomainSegments: 2, tlds: { allow: false } }).lowercase().trim();

/**
 * Policy for NEW passwords: at least 8 characters with a lower case letter, an
 * upper case letter and a digit. The old pattern (`^[a-zA-Z0-9]{3,30}$`) allowed
 * three-character passwords and forbade symbols entirely.
 */
const newPassword = () =>
    Joi.string()
        .min(8)
        .max(64)
        .pattern(/[a-z]/, "lowercase letter")
        .pattern(/[A-Z]/, "uppercase letter")
        .pattern(/[0-9]/, "digit")
        .required()
        .messages({
            "string.pattern.name": "Password must contain at least one {#name}",
            "string.min": "Password must be at least 8 characters",
        });

/**
 * Login deliberately does NOT enforce the format policy: accounts created before
 * the policy changed must still be able to sign in, and echoing the policy back
 * on a login failure tells an attacker what to generate.
 */
const anyPassword = () => Joi.string().min(1).max(200).required();

export const registerSchema = Joi.object<RegisterInput & { confirmPassword: string }>({
    userName: Joi.string().alphanum().min(3).max(20).required(),
    email: email().required(),
    password: newPassword(),
    confirmPassword: Joi.string().valid(Joi.ref("password")).required()
        .messages({ "any.only": "confirmPassword must match password" }),
    language: Joi.string().valid("en", "ar"),
    referralCode: Joi.string().trim().alphanum().min(4).max(12).uppercase(),
}).required();

export const activateSchema = Joi.object<ActivateInput>({
    activationCode: Joi.string().hex().length(64).required()
        .messages({ "string.hex": "Invalid activation code", "string.length": "Invalid activation code" }),
}).required();

export const loginSchema = Joi.object<LoginInput>({
    email: email().required(),
    password: anyPassword(),
}).required();

export const forgetPasswordSchema = Joi.object<ForgetPasswordInput>({
    email: email().required(),
}).required();

export const resetPasswordSchema = Joi.object<ResetPasswordInput & { confirmPassword: string }>({
    email: email().required(),
    forgetCode: Joi.string().length(6).pattern(/^\d{6}$/).required()
        .messages({ "string.pattern.base": "Reset code must be 6 digits" }),
    password: newPassword(),
    confirmPassword: Joi.string().valid(Joi.ref("password")).required()
        .messages({ "any.only": "confirmPassword must match password" }),
}).required();

/**
 * `PATCH /auth/me`. At least one field; `phone` and `address` may be sent as an
 * empty string to clear them. Email and role are not accepted here at all -
 * `stripUnknown` drops them before a handler could see them.
 */
export const updateProfileSchema = Joi.object<UpdateProfileInput>({
    userName: Joi.string().alphanum().min(3).max(20),
    phone: Joi.string().trim().max(30).pattern(/^[+\d][\d\s()-]*$/).allow("")
        .messages({ "string.pattern.base": "Phone may contain digits, spaces, (), - and a leading +" }),
    address: Joi.string().trim().max(300).allow(""),
    language: Joi.string().valid("en", "ar"),
    smsNotifications: Joi.boolean(),
}).min(1);

export const changePasswordSchema = Joi.object<ChangePasswordInput & { confirmPassword: string }>({
    // Optional only for an account that has no password yet (Google/Apple sign-in); the service checks.
    currentPassword: Joi.string().min(1).max(200),
    password: newPassword(),
    confirmPassword: Joi.string().valid(Joi.ref("password")).required()
        .messages({ "any.only": "confirmPassword must match password" }),
}).required();

export const listUsersSchema = Joi.object<ListUsersQuery>({
    page: Joi.number().integer().min(1).default(DEFAULT_PAGE),
    limit: Joi.number().integer().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
    role: Joi.string().valid(...USER_ROLES),
    isConfirmed: Joi.boolean(),
    q: Joi.string().trim().min(2).max(80),
});

export const updateRoleSchema = Joi.object<UpdateRoleInput>({
    id: Joi.string().custom(isValidIdObject).required(),
    role: Joi.string().valid(...GRANTABLE_ROLES).required()
        .messages({ "any.only": "role must be one of: customer, vendor, driver" }),
});

/* ------------------------------------------------------ account deletion */

/** `DELETE /auth/me`: the password, or - for an account without one - the word DELETE. */
export const deleteMeSchema = Joi.object({
    password: Joi.string().max(128),
    confirmation: Joi.string().valid("DELETE"),
});

export const deletionRequestSchema = Joi.object({ email: email().required() }).required();

export const deletionConfirmSchema = Joi.object({
    email: email().required(),
    code: Joi.string().pattern(/^\d{6}$/).required().messages({ "string.pattern.base": "code must be the 6 digits from the email" }),
}).required();

export const userIdSchema = Joi.object({ id: Joi.string().custom(isValidIdObject).required() });

/* ------------------------------------------------------ Phone verification */

const internationalPhone = () =>
    Joi.string()
        .trim()
        .max(30)
        .custom((value: string, helpers) => (INTERNATIONAL_PHONE.test(normalizePhone(value)) ? value : helpers.error("string.pattern.base")))
        .messages({ "string.pattern.base": "Use the international form with the country code, e.g. +20 100 000 0000" });

export const phoneSendCodeSchema = Joi.object({ phone: internationalPhone().required() }).required();

export const phoneVerifySchema = Joi.object({
    phone: internationalPhone().required(),
    code: Joi.string().trim().pattern(/^\d{6}$/).required().messages({ "string.pattern.base": "The code is 6 digits" }),
}).required();

/* ---------------------------------------------------------- Google / Apple */

const provider = () => Joi.string().valid(...SOCIAL_PROVIDERS).required();
const idToken = () => Joi.string().trim().min(20).max(8192).required();

export const socialSignInSchema = Joi.object({
    provider: provider(),
    idToken: idToken(),
    nonce: Joi.string().trim().min(8).max(200),
    userName: Joi.string().alphanum().min(3).max(20),
    language: Joi.string().valid("en", "ar"),
}).required();

export const socialLinkSchema = Joi.object({ provider: provider(), idToken: idToken(), nonce: Joi.string().trim().min(8).max(200) }).required();

export const socialProviderSchema = Joi.object({ provider: provider() }).required();

/* ------------------------------------------------------------- Email change */

export const emailChangeSchema = Joi.object({
    newEmail: email().required(),
    // Required for an account with a password; the service checks.
    password: Joi.string().min(1).max(200),
}).required();

export const emailConfirmSchema = Joi.object({
    code: Joi.string().trim().pattern(/^\d{6}$/).required().messages({ "string.pattern.base": "The code is 6 digits" }),
}).required();
