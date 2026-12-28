import { failure, op, pagingQuery, paginationExample } from "./builder";

/**
 * Auth routes added for the multi-restaurant platform: self-service profile and
 * password, sign-out variants, and the administrators' account directory.
 * Merged into the Auth paths by `utils/swagger.ts`.
 */

const user = {
    _id: "665f1a119a3e4d0012ab3400",
    userName: "tester",
    email: "tester@example.com",
    role: "customer",
    isConfirmed: true,
    phone: "+20 100 000 0000",
    address: "12 Nile Street, Cairo",
    language: "ar",
    phoneVerified: false,
    hasPassword: true,
    linkedAccounts: [],
    smsNotifications: true,
    createdAt: "2026-03-01T10:00:00.000Z",
};

const ROLES = "customer | vendor | driver | admin";

export const accountDocs = {
    "/auth/me": {
        patch: op({
            tag: "Auth",
            summary: "Update my profile",
            description:
                "Changes any of `userName` (3-20 letters/digits), `phone`, `address`, `smsNotifications` (order updates by SMS, " +
                "when the platform sends them) and `language` (`en` | `ar` - the " +
                "language your notifications and pushes are written in). Send an empty string to " +
                "clear phone or address. A new phone number is no longer verified (`phoneVerified` turns false until POST " +
                "/auth/phone/verify). Email and role cannot be changed here - unknown keys are stripped. At " +
                "least one field is required.",
            roles: ["any signed-in user"],
            body: { example: { userName: "tester", phone: "+20 100 000 0000", address: "12 Nile Street, Cairo", language: "ar" } },
            ok: { description: "The updated account", example: { message: "Profile updated", user } },
        }),
        delete: op({
            tag: "Auth",
            summary: "Delete my account",
            description:
                "Permanent. Removes everything that identifies you - name, email, phone, addresses, favourites, basket, " +
                "notifications, devices, wallet balance, and the contact details on your past orders - and signs you out " +
                "everywhere. Past orders stay (anonymised) for the restaurants' records. Confirm with your `password`; an " +
                "account that signs in only with Google or Apple sends `confirmation: \"DELETE\"` instead. Refused while an " +
                "order is in progress, while a vendor still owns restaurants, or while a driver has deliveries or cash to settle.",
            roles: ["any signed-in user"],
            body: { example: { password: "Passw0rdTest" } },
            ok: { description: "Deleted", example: { message: "Your account has been deleted" } },
            errors: {
                400: failure("INVALID_CURRENT_PASSWORD - the password is wrong", "INVALID_CURRENT_PASSWORD", "Your password is not correct"),
                403: failure("FORBIDDEN - administrator accounts cannot be deleted here", "FORBIDDEN", "Administrator accounts cannot be deleted here"),
                409: failure(
                    "ACTIVE_ORDERS / OWNS_RESTAURANTS / ACTIVE_DELIVERIES / BALANCE_OUTSTANDING - something is still in progress",
                    "ACTIVE_ORDERS",
                    "You have an order in progress - the account can be deleted once it is finished"
                ),
            },
        }),
    },

    "/auth/account-deletion/request": {
        post: op({
            tag: "Auth",
            summary: "Ask to delete an account (web)",
            description:
                "For a web page where someone who no longer has the app can delete their account (the stores ask for one). " +
                "Emails a 6-digit code, valid 10 minutes, to the address - if it belongs to an account. The answer is the same " +
                "either way. Rate limited per IP and per address.",
            body: { example: { email: "tester@example.com" } },
            ok: { description: "Always the same answer", example: { message: "If that email has an account, a confirmation code has been sent to it." } },
            errors: { 502: failure("EMAIL_SEND_FAILED - the email could not be sent", "EMAIL_SEND_FAILED", "Could not send the email, please try again later") },
        }),
    },

    "/auth/account-deletion/confirm": {
        post: op({
            tag: "Auth",
            summary: "Confirm deleting an account (web)",
            description:
                "The code from the email deletes the account, exactly as `DELETE /auth/me` does. A code dies after 5 wrong guesses. " +
                "Refusals (an order in progress, and so on) leave the code usable until it expires.",
            body: { example: { email: "tester@example.com", code: "482913" } },
            ok: { description: "Deleted", example: { message: "The account has been deleted" } },
            errors: {
                400: failure("INVALID_DELETION_CODE - wrong, expired or used up", "INVALID_DELETION_CODE", "Invalid or expired code"),
                409: failure(
                    "ACTIVE_ORDERS - an order is still in progress; OWNS_RESTAURANTS - a vendor still owns restaurants; ACTIVE_DELIVERIES / BALANCE_OUTSTANDING - a driver's deliveries or cash are not settled",
                    "ACTIVE_ORDERS",
                    "You have an order in progress - the account can be deleted once it is finished"
                ),
            },
        }),
    },

    "/auth/change-password": {
        post: op({
            tag: "Auth",
            summary: "Change my password",
            description:
                "Requires the current password even though the session is valid - except for an account made by Google/Apple " +
                "sign-in that has no password yet (`hasPassword: false`), which sets its first one without it. The new password follows the " +
                "registration policy (8-64 characters, lower, upper, digit). Every OTHER session of the account " +
                "is revoked; the one making the request stays signed in.",
            roles: ["any signed-in user"],
            body: {
                example: { currentPassword: "Passw0rdTest", password: "N3wPassw0rd", confirmPassword: "N3wPassw0rd" },
            },
            ok: {
                description: "Password changed",
                example: { message: "Password changed. Other devices have been signed out." },
            },
            errors: {
                400: failure("INVALID_CURRENT_PASSWORD - the current password is wrong", "INVALID_CURRENT_PASSWORD", "Current password is incorrect"),
            },
        }),
    },

    "/auth/email/change": {
        post: op({
            tag: "Auth",
            summary: "Change my email - step 1",
            description:
                "Sends a 6-digit code to `newEmail` (it lives 10 minutes and takes 5 guesses). Confirm with the password - " +
                "an account made by Google/Apple sign-in without a password needs none. Nothing changes until the code comes back.",
            roles: ["any signed-in user"],
            body: { example: { newEmail: "amina.new@example.com", password: "Passw0rdTest" } },
            ok: { description: "Code sent", example: { message: "We sent a code to the new address", sentTo: "a**********@example.com", expiresInSeconds: 600 } },
            errors: {
                400: failure("INVALID_CURRENT_PASSWORD", "INVALID_CURRENT_PASSWORD", "Your password is not correct"),
                409: failure("EMAIL_TAKEN - another account uses it; SAME_EMAIL", "EMAIL_TAKEN", "An account with this email already exists"),
                502: failure("EMAIL_SEND_FAILED", "EMAIL_SEND_FAILED", "Could not send the email, please try again later"),
            },
        }),
    },

    "/auth/email/confirm": {
        post: op({
            tag: "Auth",
            summary: "Change my email - step 2",
            description:
                "The code from the new address moves the account to it. The previous address is told, and every other session " +
                "is signed out (this one stays). Google/Apple sign-in keeps working.",
            roles: ["any signed-in user"],
            body: { example: { code: "482913" } },
            ok: { description: "Changed", example: { message: "Your email was changed", user: { ...user, email: "amina.new@example.com" } } },
            errors: {
                400: failure("INVALID_CODE - wrong or expired; TOO_MANY_ATTEMPTS - request a new code", "INVALID_CODE", "Invalid or expired code"),
                409: failure("EMAIL_TAKEN - someone registered the address meanwhile", "EMAIL_TAKEN", "An account with this email already exists"),
            },
        }),
    },

    "/auth/phone/send-code": {
        post: op({
            tag: "Auth",
            summary: "Text me a code to verify my phone",
            description:
                "Sends a 6-digit code to `phone` (international form, with the country code). The code lives 10 minutes and " +
                "takes 5 wrong guesses. A new code can be asked for after 60 seconds, at most 5 an hour. A number verified on " +
                "another account is refused. When the platform requires it (`requireVerifiedPhoneForCash` in settings), only " +
                "accounts with a verified phone can pay cash on delivery.",
            roles: ["any signed-in user"],
            body: { example: { phone: "+20 100 000 0000" } },
            ok: { description: "Sent", example: { message: "Code sent", phone: "********0000", expiresInSeconds: 600, resendInSeconds: 60 } },
            errors: {
                409: failure("PHONE_TAKEN - verified on another account; PHONE_ALREADY_VERIFIED", "PHONE_TAKEN", "This number is verified on another account"),
                429: failure("CODE_RECENTLY_SENT - wait (details say how long); TOO_MANY_CODES - 5 in the last hour", "CODE_RECENTLY_SENT", "Wait 42 seconds before asking for another code"),
                502: failure("SMS_SEND_FAILED - the text could not be sent", "SMS_SEND_FAILED", "The code could not be sent - check the number and try again"),
                503: failure("SMS_UNAVAILABLE - no text provider is configured", "SMS_UNAVAILABLE", "Phone verification is not available right now"),
            },
        }),
    },

    "/auth/phone/verify": {
        post: op({
            tag: "Auth",
            summary: "Verify my phone with the code",
            description: "The number becomes the account's phone, marked `phoneVerified: true`.",
            roles: ["any signed-in user"],
            body: { example: { phone: "+20 100 000 0000", code: "123456" } },
            ok: { description: "Verified", example: { message: "Phone number verified", user: { ...user, phone: "+201000000000", phoneVerified: true } } },
            errors: {
                400: failure("INVALID_CODE - wrong, expired or for another number; TOO_MANY_ATTEMPTS - ask for a new code", "INVALID_CODE", "Invalid or expired code"),
                409: failure("PHONE_TAKEN - another account verified it first", "PHONE_TAKEN", "This number is verified on another account"),
            },
        }),
    },

    "/auth/social/providers": {
        get: op({
            tag: "Auth",
            summary: "Which social sign-ins are on",
            description: "The apps show a Google / Apple button only for the providers switched on here.",
            ok: { description: "Providers", example: { providers: { google: true, apple: true } } },
        }),
    },

    "/auth/social/{provider}": {
        post: op({
            tag: "Auth",
            summary: "Sign in with Google or Apple",
            description:
                "`provider` is `google` or `apple`; `idToken` is the ID token the platform SDK returned. It is verified against " +
                "the provider's published keys, our client ids (`GOOGLE_CLIENT_IDS` / `APPLE_CLIENT_IDS`) and, when sent, the " +
                "`nonce`. A known profile signs in to its account. Otherwise, when the provider vouches for the email, the account " +
                "with that email is linked and signs in (an unconfirmed registration of that email is taken over by its proven " +
                "owner); failing that a new customer account is created (201, `created: true`, `hasPassword: false` - `userName` and " +
                "`language` are used for it). Administrators cannot sign in this way. Answers a session token exactly like login.",
            params: [{ name: "provider", description: "google | apple", example: "google" }],
            body: { example: { idToken: "eyJhbGciOiJSUzI1NiIsImtpZCI6Ij...", nonce: "3b1f0c6d9a", userName: "amina", language: "ar" } },
            ok: {
                description: "Signed in (200) or signed up (201)",
                example: { message: "Login successful", token: "eyJhbGciOiJIUzI1NiIs...", user: { ...user, linkedAccounts: ["google"] }, created: false },
            },
            errors: {
                401: failure("INVALID_SOCIAL_TOKEN - the token is forged, expired, for another app or the nonce does not match", "INVALID_SOCIAL_TOKEN", "This sign-in could not be verified - try again"),
                403: failure("SOCIAL_DISABLED - that provider is not configured; SOCIAL_NOT_ALLOWED - an administrator account", "SOCIAL_DISABLED", "Sign in with Apple is not enabled"),
                409: failure("SOCIAL_ACCOUNT_IN_USE", "SOCIAL_ACCOUNT_IN_USE", "This account is already linked to another profile"),
                503: failure("SOCIAL_UNAVAILABLE - the provider's keys could not be fetched", "SOCIAL_UNAVAILABLE", "Sign-in is unavailable right now - try again"),
            },
        }),
        delete: op({
            tag: "Auth",
            summary: "Unlink Google or Apple",
            description: "Refused when it is the only way left to sign in (no password, no other profile) - set a password first.",
            roles: ["any signed-in user"],
            params: [{ name: "provider", description: "google | apple", example: "google" }],
            ok: { description: "Unlinked", example: { message: "Google unlinked", user } },
            errors: {
                404: failure("SOCIAL_NOT_LINKED", "SOCIAL_NOT_LINKED", "No google profile is linked"),
                409: failure("LAST_SIGN_IN_METHOD", "LAST_SIGN_IN_METHOD", "Set a password first - this is the only way you can sign in"),
            },
        }),
    },

    "/auth/social/{provider}/link": {
        post: op({
            tag: "Auth",
            summary: "Link Google or Apple to my account",
            description: "Afterwards that profile signs in to this account.",
            roles: ["any signed-in user"],
            params: [{ name: "provider", description: "google | apple", example: "apple" }],
            body: { example: { idToken: "eyJhbGciOiJSUzI1NiIsImtpZCI6Ij..." } },
            ok: { description: "Linked", example: { message: "Apple linked", user: { ...user, linkedAccounts: ["apple"] } } },
            errors: {
                401: failure("INVALID_SOCIAL_TOKEN", "INVALID_SOCIAL_TOKEN", "This sign-in could not be verified - try again"),
                409: failure("SOCIAL_ACCOUNT_IN_USE - linked to another account; SOCIAL_ALREADY_LINKED - another profile of this provider is linked", "SOCIAL_ACCOUNT_IN_USE", "This profile is already linked to another account"),
            },
        }),
    },

    "/auth/logout": {
        post: op({
            tag: "Auth",
            summary: "Sign out this device",
            description: "Revokes only the session this request authenticated with. Same effect as `GET /auth`.",
            roles: ["any signed-in user"],
            ok: { description: "Signed out", example: { message: "Logged out successfully" } },
        }),
    },

    "/auth/logout-all": {
        post: op({
            tag: "Auth",
            summary: "Sign out every device",
            description: "Revokes every session of the account, including this one.",
            roles: ["any signed-in user"],
            ok: { description: "Signed out everywhere", example: { message: "Logged out on every device" } },
        }),
    },

    "/auth/users": {
        get: op({
            tag: "Auth",
            summary: "Account directory",
            description: `Newest first. Filter by \`role\` (${ROLES}), \`isConfirmed\`, or \`q\` - a case-insensitive substring of email or username (2-80 characters, matched literally).`,
            roles: ["admin"],
            query: [
                ...pagingQuery(),
                { name: "role", schema: { type: "string", enum: ["customer", "vendor", "driver", "admin"] } },
                { name: "isConfirmed", schema: { type: "boolean" } },
                { name: "q", schema: { type: "string", minLength: 2, maxLength: 80 } },
            ],
            ok: { description: "One page of accounts", example: { users: [user], pagination: paginationExample } },
        }),
    },

    "/auth/users/{id}": {
        delete: op({
            tag: "Auth",
            summary: "Delete an account",
            description: "The same deletion as `DELETE /auth/me`, by an administrator. Administrators cannot be deleted. Recorded in the audit log.",
            roles: ["admin"],
            params: [{ name: "id", description: "User id" }],
            ok: { description: "Deleted", example: { message: "Account deleted" } },
            errors: {
                404: failure("USER_NOT_FOUND - no such account, or already deleted", "USER_NOT_FOUND", "User not found"),
                409: failure("ACTIVE_ORDERS / OWNS_RESTAURANTS / ACTIVE_DELIVERIES / BALANCE_OUTSTANDING", "OWNS_RESTAURANTS", "This account still owns restaurants - an administrator must move them to another owner first"),
            },
        }),
    },

    "/auth/users/{id}/role": {
        patch: op({
            tag: "Auth",
            summary: "Change an account's role",
            description:
                "Moves an account between `customer`, `vendor` and `driver`. `admin` cannot be granted, and an " +
                "administrator's account cannot be changed - it answers 404 exactly like an unknown id. An account " +
                "leaving the driver role is taken off the rota (deactivated, off shift) in the same request. " +
                "Recorded in the audit log as field `role`.",
            roles: ["admin"],
            params: [{ name: "id", description: "User id" }],
            body: { example: { role: "vendor" } },
            ok: { description: "The account with its new role", example: { message: "Role updated", user: { ...user, role: "vendor" } } },
            errors: {
                404: failure("USER_NOT_FOUND - no such account, or it is an administrator", "USER_NOT_FOUND", "User not found"),
            },
        }),
    },
};

export default accountDocs;
