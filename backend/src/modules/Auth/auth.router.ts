import { Router } from "express";
import {
    activatedAccount,
    changePassword,
    confirmDeletion,
    deleteMe,
    deleteUser,
    getUser,
    linkSocial,
    confirmEmailChange,
    requestEmailChange,
    sendPhoneCode,
    socialProviders,
    socialSignIn,
    unlinkSocial,
    verifyPhone,
    listUsers,
    login,
    logout,
    logoutEverywhere,
    listSessions,
    revokeSession,
    register,
    requestDeletion,
    resetPassword,
    sendForgetPassword,
    updateProfile,
    updateUserRole,
} from "./auth.controller";
import {
    activateSchema,
    changePasswordSchema,
    deleteMeSchema,
    deletionConfirmSchema,
    deletionRequestSchema,
    forgetPasswordSchema,
    listUsersSchema,
    loginSchema,
    phoneSendCodeSchema,
    emailChangeSchema,
    emailConfirmSchema,
    phoneVerifySchema,
    registerSchema,
    socialLinkSchema,
    socialProviderSchema,
    socialSignInSchema,
    resetPasswordSchema,
    updateProfileSchema,
    updateRoleSchema,
    userIdSchema,
} from "./auth.validation";
import { isValid } from "../../middlewares/validation.middleware";
import { isAuthentcated } from "../../middlewares/authentication.middleware";
import { isAuthorized } from "../../middlewares/authorization.middleware";
import {
    accountRecoveryLimiter,
    authLimiter,
    recoveryEmailLimiter,
    resetEmailLimiter,
} from "../../common/middlewares/rate-limiters";

const router = Router();

/**
 * @route   POST /auth/register
 * @access  Public
 */
router.post("/register", accountRecoveryLimiter, isValid(registerSchema), register);

/**
 * @route   GET /auth/confirm-email/:activationCode
 * @access  Public
 * @note    auth.service builds exactly this path when it emails the link.
 */
router.get("/confirm-email/:activationCode", isValid(activateSchema), activatedAccount);

/**
 * @route   POST /auth/login
 * @access  Public
 */
router.post("/login", authLimiter, isValid(loginSchema), login);

/**
 * @route   PATCH /auth/forget-password
 * @access  Public — limited per IP and per target email
 */
router.patch(
    "/forget-password",
    accountRecoveryLimiter,
    recoveryEmailLimiter,
    isValid(forgetPasswordSchema),
    sendForgetPassword
);

/**
 * @route   PATCH /auth/reset-password
 * @access  Public — limited per IP and per target email; each code dies after 5 misses
 */
router.patch("/reset-password", authLimiter, resetEmailLimiter, isValid(resetPasswordSchema), resetPassword);

/**
 * @route   GET /auth/me   ·   PATCH /auth/me
 * @access  Private
 */
router.get("/me", isAuthentcated, getUser);
router.patch("/me", isAuthentcated, isValid(updateProfileSchema), updateProfile);

/**
 * @route   DELETE /auth/me   body { password } (or { confirmation: "DELETE" } for an account without a password)
 * @desc    Delete my account - the in-app deletion the app stores require
 * @access  Private
 */
router.delete("/me", isAuthentcated, authLimiter, isValid(deleteMeSchema), deleteMe);

/**
 * @route   POST /auth/account-deletion/request  { email }  ·  POST /auth/account-deletion/confirm  { email, code }
 * @desc    Delete an account from a web page, by a code emailed to its address
 * @access  Public - limited per IP and per target email; each code dies after 5 misses
 */
router.post("/account-deletion/request", accountRecoveryLimiter, recoveryEmailLimiter, isValid(deletionRequestSchema), requestDeletion);
router.post("/account-deletion/confirm", authLimiter, resetEmailLimiter, isValid(deletionConfirmSchema), confirmDeletion);

/**
 * @route   POST /auth/phone/send-code  { phone }  ·  POST /auth/phone/verify  { phone, code }
 * @desc    Prove a phone number with a texted 6-digit code
 * @access  Private - a code a minute, 5 an hour; 5 wrong guesses per code
 */
router.post("/phone/send-code", isAuthentcated, accountRecoveryLimiter, isValid(phoneSendCodeSchema), sendPhoneCode);
router.post("/phone/verify", isAuthentcated, authLimiter, isValid(phoneVerifySchema), verifyPhone);

/**
 * @route   POST /auth/email/change  { newEmail, password? }  ·  POST /auth/email/confirm  { code }
 * @desc    Move the account to a new email, proven by a code sent to it
 * @access  Private
 */
router.post("/email/change", isAuthentcated, accountRecoveryLimiter, isValid(emailChangeSchema), requestEmailChange);
router.post("/email/confirm", isAuthentcated, authLimiter, isValid(emailConfirmSchema), confirmEmailChange);

/**
 * @route   GET /auth/social/providers  ·  POST /auth/social/:provider  { idToken, nonce?, userName?, language? }
 * @desc    Sign in (or sign up) with a Google or Apple ID token
 * @access  Public
 * @route   POST /auth/social/:provider/link  { idToken }  ·  DELETE /auth/social/:provider
 * @access  Private
 */
router.get("/social/providers", socialProviders);
router.post("/social/:provider", authLimiter, isValid(socialSignInSchema), socialSignIn);
router.post("/social/:provider/link", isAuthentcated, authLimiter, isValid(socialLinkSchema), linkSocial);
router.delete("/social/:provider", isAuthentcated, isValid(socialProviderSchema), unlinkSocial);

/**
 * @route   POST /auth/change-password
 * @access  Private — current password required (except for an account made by Google/Apple sign-in
 *          that has no password yet); other sessions are revoked
 */
router.post("/change-password", isAuthentcated, authLimiter, isValid(changePasswordSchema), changePassword);

/**
 * @route   POST /auth/logout      (this device)
 * @route   POST /auth/logout-all  (every device)
 * @route   GET  /auth             (this device - kept for existing clients)
 * @access  Private
 */
router.post("/logout", isAuthentcated, logout);
router.post("/logout-all", isAuthentcated, logoutEverywhere);

/** @route GET /auth/sessions  @desc The devices signed in to this account  @access Any signed-in user */
router.get("/sessions", isAuthentcated, listSessions);

/** @route DELETE /auth/sessions/:id  @desc Sign one other device out  @access Any signed-in user */
router.delete("/sessions/:id", isAuthentcated, isValid(userIdSchema), revokeSession);
router.get("/", isAuthentcated, logout);

/**
 * @route   GET /auth/users               ·   PATCH /auth/users/:id/role
 * @desc    The account directory and role changes (customer / vendor / driver)
 * @access  Admin
 */
router.get("/users", isAuthentcated, isAuthorized("admin"), isValid(listUsersSchema), listUsers);
router.patch("/users/:id/role", isAuthentcated, isAuthorized("admin"), isValid(updateRoleSchema), updateUserRole);
router.delete("/users/:id", isAuthentcated, isAuthorized("admin"), isValid(userIdSchema), deleteUser);

export default router;
