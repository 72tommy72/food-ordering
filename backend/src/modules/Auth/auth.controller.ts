import { Request, Response } from "express";
import * as authService from "./auth.service";
import * as deletion from "./account-deletion.service";
import * as phone from "./phone-verification.service";
import * as social from "./social/social-login.service";
import * as emailChange from "./email-change.service";
import { sha256Hex } from "../../common/security/hash";
import { SocialProvider } from "./auth.model";
import { catchError } from "../../utils/catchError";
import { AppError } from "../../common/errors/app-error";
import { validatedInput } from "../../middlewares/validation.middleware";
import {
    ActivateInput,
    ChangePasswordInput,
    ForgetPasswordInput,
    ListUsersQuery,
    LoginInput,
    RegisterInput,
    ResetPasswordInput,
    UpdateProfileInput,
    UpdateRoleInput,
} from "./auth.types";
import { actorOf } from "../../common/types/actor";
import { env } from "../../config/env";

/**
 * Controllers do three things only: read HTTP input, call the service, write the
 * HTTP response. Failures travel to the central error handler as thrown AppErrors.
 *
 * The envelopes are built by hand here rather than through `sendSuccess`, and
 * deliberately so: these seven responses are the oldest contract in the API and
 * changing how they are assembled is a risk with no return. What did change is
 * the input side - the body and the activation code now come from `req.validated`
 * rather than raw `req.body` / `req.params`, so a handler can only ever see keys
 * its schema declared.
 */

export const register = catchError(async (req: Request, res: Response) => {
    const { userName, email, password, language, referralCode } = validatedInput<RegisterInput>(req);
    const data = await authService.register({ userName, email, password, language, referralCode });
    res.status(201).json({ success: true, ...data });
});

/**
 * The emailed activation link opens in a browser: a browser (one that prefers
 * HTML) is sent on to the web app's result page; an app or API client calling
 * the same URL gets the JSON answer as before.
 */
export const activatedAccount = catchError(async (req: Request, res: Response) => {
    const wantsPage = req.accepts(["json", "html"]) === "html";
    if (!wantsPage) {
        const data = await authService.activateAccount(validatedInput<ActivateInput>(req));
        res.status(200).json({ success: true, ...data });
        return;
    }
    const page = new URL("/account/activated", env.CLIENT_URL);
    try {
        await authService.activateAccount(validatedInput<ActivateInput>(req));
        page.searchParams.set("status", "success");
    } catch (error) {
        page.searchParams.set("status", "invalid");
        page.searchParams.set("code", error instanceof AppError ? error.code : "INTERNAL_ERROR");
    }
    res.redirect(303, page.toString());
});

export const login = catchError(async (req: Request, res: Response) => {
    const { email, password } = validatedInput<LoginInput>(req);
    const data = await authService.login({ email, password }, req.headers["user-agent"]);
    res.status(200).json({ success: true, ...data });
});

export const sendForgetPassword = catchError(async (req: Request, res: Response) => {
    const { email } = validatedInput<ForgetPasswordInput>(req);
    const data = await authService.forgetPassword({ email });
    res.status(200).json({ success: true, ...data });
});

export const resetPassword = catchError(async (req: Request, res: Response) => {
    const { email, forgetCode, password } = validatedInput<ResetPasswordInput>(req);
    const data = await authService.resetPassword({ email, forgetCode, password });
    res.status(200).json({ success: true, ...data });
});

export const getUser = catchError(async (req: Request, res: Response) => {
    if (!req.user) throw AppError.unauthorized();
    const data = await authService.getUser(req.user);
    res.status(200).json({ success: true, ...data });
});

export const logout = catchError(async (req: Request, res: Response) => {
    if (!req.user) throw AppError.unauthorized();
    const data = await authService.logout(String(req.user._id), req.authToken);
    res.status(200).json({ success: true, ...data });
});

export const listSessions = catchError(async (req: Request, res: Response) => {
    if (!req.user) throw AppError.unauthorized();
    const data = await authService.listSessions(String(req.user._id), req.authToken);
    res.status(200).json({ success: true, ...data });
});

export const revokeSession = catchError(async (req: Request, res: Response) => {
    if (!req.user) throw AppError.unauthorized();
    const data = await authService.revokeSession(String(req.user._id), validatedInput<{ id: string }>(req).id, req.authToken);
    res.status(200).json({ success: true, ...data });
});

export const logoutEverywhere = catchError(async (req: Request, res: Response) => {
    if (!req.user) throw AppError.unauthorized();
    const data = await authService.logoutEverywhere(String(req.user._id));
    res.status(200).json({ success: true, ...data });
});

export const updateProfile = catchError(async (req: Request, res: Response) => {
    if (!req.user) throw AppError.unauthorized();
    const data = await authService.updateProfile(String(req.user._id), validatedInput<UpdateProfileInput>(req));
    res.status(200).json({ success: true, ...data });
});

export const changePassword = catchError(async (req: Request, res: Response) => {
    if (!req.user) throw AppError.unauthorized();
    const { currentPassword, password } = validatedInput<ChangePasswordInput>(req);
    const data = await authService.changePassword(String(req.user._id), req.authToken, { currentPassword, password });
    res.status(200).json({ success: true, ...data });
});

export const listUsers = catchError(async (req: Request, res: Response) => {
    const data = await authService.listUsers(validatedInput<ListUsersQuery>(req));
    res.status(200).json({ success: true, ...data });
});

export const updateUserRole = catchError(async (req: Request, res: Response) => {
    if (!req.user) throw AppError.unauthorized();
    const data = await authService.updateUserRole(actorOf(req.user), validatedInput<UpdateRoleInput>(req));
    res.status(200).json({ success: true, ...data });
});

/* ------------------------------------------------------ account deletion */

export const deleteMe = catchError(async (req: Request, res: Response) => {
    if (!req.user) throw AppError.unauthorized();
    const data = await deletion.deleteOwnAccount(String(req.user._id), validatedInput<{ password?: string; confirmation?: string }>(req));
    res.status(200).json({ success: true, ...data });
});

export const requestDeletion = catchError(async (req: Request, res: Response) => {
    const data = await deletion.requestDeletionByEmail(validatedInput<{ email: string }>(req).email);
    res.status(200).json({ success: true, ...data });
});

export const confirmDeletion = catchError(async (req: Request, res: Response) => {
    const { email, code } = validatedInput<{ email: string; code: string }>(req);
    const data = await deletion.confirmDeletionByEmail(email, code);
    res.status(200).json({ success: true, ...data });
});

export const deleteUser = catchError(async (req: Request, res: Response) => {
    if (!req.user) throw AppError.unauthorized();
    const data = await deletion.deleteAccountAsAdmin(actorOf(req.user), validatedInput<{ id: string }>(req).id);
    res.status(200).json({ success: true, ...data });
});

/* ------------------------------------------------------ Phone verification */

const userIdOf = (req: Request): string => {
    if (!req.user) throw AppError.unauthorized();
    return String(req.user._id);
};

export const sendPhoneCode = catchError(async (req: Request, res: Response) => {
    const data = await phone.sendPhoneCode(userIdOf(req), validatedInput<{ phone: string }>(req).phone);
    res.status(200).json({ success: true, ...data });
});

export const verifyPhone = catchError(async (req: Request, res: Response) => {
    const { phone: number, code } = validatedInput<{ phone: string; code: string }>(req);
    const data = await phone.verifyPhoneCode(userIdOf(req), number, code);
    res.status(200).json({ success: true, ...data });
});

/* ---------------------------------------------------------- Google / Apple */

export const socialProviders = catchError(async (_req: Request, res: Response) => {
    res.status(200).json({ success: true, providers: social.socialProviders() });
});

export const socialSignIn = catchError(async (req: Request, res: Response) => {
    const { provider, ...input } = validatedInput<social.SocialSignInInput & { provider: SocialProvider }>(req);
    const data = await social.socialSignIn(provider, input, req.headers["user-agent"]);
    res.status(data.created ? 201 : 200).json({ success: true, ...data });
});

export const linkSocial = catchError(async (req: Request, res: Response) => {
    const { provider, ...input } = validatedInput<{ provider: SocialProvider; idToken: string; nonce?: string }>(req);
    res.status(200).json({ success: true, ...(await social.linkSocial(userIdOf(req), provider, input)) });
});

export const unlinkSocial = catchError(async (req: Request, res: Response) => {
    const { provider } = validatedInput<{ provider: SocialProvider }>(req);
    res.status(200).json({ success: true, ...(await social.unlinkSocial(userIdOf(req), provider)) });
});

/* ------------------------------------------------------------- Email change */

export const requestEmailChange = catchError(async (req: Request, res: Response) => {
    const input = validatedInput<{ newEmail: string; password?: string }>(req);
    res.status(200).json({ success: true, ...(await emailChange.requestEmailChange(userIdOf(req), input)) });
});

export const confirmEmailChange = catchError(async (req: Request, res: Response) => {
    const { code } = validatedInput<{ code: string }>(req);
    const data = await emailChange.confirmEmailChange(userIdOf(req), code, req.authToken ? sha256Hex(req.authToken) : undefined);
    res.status(200).json({ success: true, ...data });
});
