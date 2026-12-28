import bcrypt from "bcryptjs";
import crypto from "crypto";
import { authRepository, AuthUserRecord } from "./auth.repository";
import { orderRepository } from "../Order/order.repository";
import { restaurantRepository } from "../Restaurant/restaurant.repository";
import { addressRepository } from "../Address/address.repository";
import { favoriteRepository } from "../Favorite/favorite.repository";
import { cartRepository } from "../Cart/cart.repository";
import { notificationRepository } from "../Notification/notification.repository";
import { deviceRepository } from "../Notification/device.repository";
import { financeRepository } from "../Finance/finance.repository";
import { balancesOf } from "../Finance/finance.fold";
import { withdrawDriver } from "../Driver/driver.service";
import { forfeitAll } from "../Wallet/wallet.service";
import { issueRepository } from "../Issue/issue.repository";
import { teamRepository } from "../Team/team.repository";
import { chatRepository } from "../Chat/chat.repository";
import { disconnectUser } from "../Realtime/realtime.hub";
import { destroyImage } from "../../utils/cloud";
import { recordAudit } from "../Audit/audit.service";
import { AppError } from "../../common/errors/app-error";
import { Actor } from "../../common/types/actor";
import { digestsMatch, sha256Hex } from "../../common/security/hash";
import { deletionCodeEmail } from "../../utils/emailTemplates";
import { sendEmail } from "../../utils/sendEmail";
import { env } from "../../config/env";
import logger from "../../utils/logger";

/**
 * Deleting an account, as the app stores require: from inside the app
 * (`DELETE /auth/me`), from a web page by emailed code (for people who no
 * longer have the app), and by an administrator.
 *
 * What "deleted" means here: everything that identifies the person is removed
 * - name, email, phone, addresses, favourites, basket, notifications, devices,
 * and the contact details on their past orders - and the account can never
 * sign in again. The account document itself stays, anonymised, because
 * orders, reviews and the finance ledger refer to it and a restaurant's books
 * must still add up.
 *
 * Refused while something is still in progress: an order being prepared or
 * delivered, restaurants the vendor still owns, a driver's open deliveries or
 * unsettled cash. Administrators cannot be deleted over HTTP.
 */

const CODE_TTL_MS = 10 * 60 * 1000;
export const MAX_DELETION_ATTEMPTS = 5;

async function assertDeletable(user: AuthUserRecord): Promise<void> {
    if (user.role === "admin") throw AppError.forbidden("Administrator accounts cannot be deleted here", "FORBIDDEN");
    if ((await orderRepository.countActiveForCustomer(user._id)) > 0) {
        throw AppError.conflict("You have an order in progress - the account can be deleted once it is finished", "ACTIVE_ORDERS");
    }
    if (user.role === "vendor" && (await restaurantRepository.findOwnedBy(String(user._id))).length > 0) {
        throw AppError.conflict("This account still owns restaurants - an administrator must move them to another owner first", "OWNS_RESTAURANTS");
    }
    if (user.role === "driver") {
        const load = await orderRepository.countActiveByDriver([user._id]);
        if ((load.get(String(user._id)) ?? 0) > 0) throw AppError.conflict("This driver still has deliveries in progress", "ACTIVE_DELIVERIES");
        const id = String(user._id);
        const balance = balancesOf(await financeRepository.allFor("driver", [id])).get(id)?.balance ?? 0;
        if (balance !== 0) throw AppError.conflict(`This driver's balance is ${balance} - settle it before deleting the account`, "BALANCE_OUTSTANDING");
    }
}

/** The deletion itself, once every check has passed. */
async function erase(user: AuthUserRecord, actor: Actor, via: "app" | "web" | "admin"): Promise<void> {
    const id = String(user._id);
    const suffix = id.slice(-8);
    const erased = await authRepository.anonymise(id, {
        userName: `deleted_${suffix}`,
        email: `deleted-${id}@deleted.invalid`,
        // A password nobody knows: the account can never be signed in to again.
        password: await bcrypt.hash(crypto.randomBytes(32).toString("hex"), env.SALT_ROUNDS),
    });
    if (!erased) throw AppError.notFound("User not found", "USER_NOT_FOUND");

    await authRepository.invalidateAllSessions(id);
    await disconnectUser(id);
    const photoAssets = await issueRepository.scrubCustomer(id);
    await Promise.all([
        deviceRepository.removeAllForUser(id),
        addressRepository.deleteAllFor(id),
        favoriteRepository.deleteAllFor(id),
        cartRepository.deleteFor(id),
        notificationRepository.deleteAllFor(id),
        orderRepository.scrubCustomerDetails(id),
        // Credit and points left in the wallet are forfeited - the books still add up.
        forfeitAll(id),
        issueRepository.closeOpenFor(id),
        // Off every restaurant team, and any invitation to the address is void.
        teamRepository.removeAllForUser(id, user.email),
        chatRepository.scrubSender(id),
    ]);
    // The complaint photos they sent go too (best effort - a stale asset must not undo the deletion).
    for (const asset of photoAssets) await destroyImage(asset);
    if (user.role === "driver") await withdrawDriver(id);

    await recordAudit(actor, `user.delete.${via}`, "user", id);
    logger.info(`Account ${id} deleted (${via}) by ${actor.role} ${actor.id}`);
}

/**
 * The person deletes their own account from the app. An account with a
 * password confirms with it; one that signs in only with Google or Apple
 * confirms by sending `confirmation: "DELETE"`.
 */
export async function deleteOwnAccount(userId: string, input: { password?: string; confirmation?: string }): Promise<{ message: string }> {
    const user = await authRepository.findByIdWithPassword(userId);
    if (!user || user.deletedAt) throw AppError.unauthorized("User no longer exists", "USER_NOT_FOUND");

    const hasPassword = (user as { hasPassword?: boolean }).hasPassword !== false;
    if (hasPassword) {
        if (!input.password || !(await bcrypt.compare(input.password, user.password))) {
            throw AppError.badRequest("Your password is not correct", "INVALID_CURRENT_PASSWORD");
        }
    } else if (input.confirmation !== "DELETE") {
        throw new AppError("Validation failed", 422, "VALIDATION_ERROR", [{ field: "confirmation", message: 'Send confirmation: "DELETE" to delete this account' }]);
    }

    await assertDeletable(user);
    await erase(user, { id: userId, role: user.role }, "app");
    return { message: "Your account has been deleted" };
}

/**
 * Step one on the web: email a code to the address, if it belongs to an
 * account. The answer is the same either way, so the page cannot be used to
 * find out who has an account.
 */
export async function requestDeletionByEmail(email: string): Promise<{ message: string }> {
    const generic = { message: "If that email has an account, a confirmation code has been sent to it." };
    const user = await authRepository.findByEmail(email);
    if (!user || user.deletedAt || !user.isConfirmed) return generic;

    const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
    await authRepository.saveDeletionCode(user._id, sha256Hex(code), new Date(Date.now() + CODE_TTL_MS));
    const mail = deletionCodeEmail(code, user.language ?? "en");
    if (!(await sendEmail({ to: email, subject: mail.subject, html: mail.html }))) {
        throw new AppError("Could not send the email, please try again later", 502, "EMAIL_SEND_FAILED");
    }
    logger.info(`Account deletion code sent to user ${user._id}`);
    return generic;
}

/** Step two on the web: the code from the email deletes the account. */
export async function confirmDeletionByEmail(email: string, code: string): Promise<{ message: string }> {
    const user = await authRepository.findByEmailWithDeletionCode(email);
    const invalid = () => AppError.badRequest("Invalid or expired code", "INVALID_DELETION_CODE");
    if (!user || !user.deletionCode) throw invalid();
    if (!user.deletionCodeExpiresAt || user.deletionCodeExpiresAt.getTime() < Date.now()) throw invalid();

    const digest = sha256Hex(code);
    if (!digestsMatch(digest, user.deletionCode)) {
        const left = await authRepository.recordFailedDeletionAttempt(user._id, MAX_DELETION_ATTEMPTS);
        throw left > 0 ? invalid() : AppError.badRequest("Too many wrong codes. Request a new one.", "INVALID_DELETION_CODE");
    }
    // Checked before the code is spent, so a refusal (an order in progress) leaves the code usable.
    await assertDeletable(user);
    if (!(await authRepository.consumeDeletionCode(user._id, digest, MAX_DELETION_ATTEMPTS))) throw invalid();

    await erase(user, { id: String(user._id), role: user.role }, "web");
    return { message: "The account has been deleted" };
}

/** An administrator deletes someone else's account (never another administrator's). */
export async function deleteAccountAsAdmin(actor: Actor, userId: string): Promise<{ message: string }> {
    const user = await authRepository.findById(userId);
    if (!user || user.deletedAt) throw AppError.notFound("User not found", "USER_NOT_FOUND");
    if (user.role === "admin") throw AppError.forbidden("Administrator accounts cannot be deleted here", "FORBIDDEN");
    await assertDeletable(user);
    await erase(user, actor, "admin");
    return { message: "Account deleted" };
}
