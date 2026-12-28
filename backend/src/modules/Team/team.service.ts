import { randomBytes } from "node:crypto";
import { Types } from "mongoose";
import { teamRepository, InvitationRecord } from "./team.repository";
import { InvitationKind } from "./team.model";
import { restaurantRepository, RestaurantRecord } from "../Restaurant/restaurant.repository";
import { restaurantInReach } from "../Restaurant/restaurant.service";
import { toRestaurantResponse } from "../Restaurant/restaurant.mapper";
import { RestaurantResponse } from "../Restaurant/restaurant.types";
import { authRepository } from "../Auth/auth.repository";
import { toPublicUser } from "../Auth/auth.mapper";
import { PublicUser } from "../Auth/auth.types";
import { maskEmail } from "../Auth/email-change.service";
import { orderRepository } from "../Order/order.repository";
import { walletRepository } from "../Wallet/wallet.repository";
import { notifyUser } from "../Notification/notification.service";
import { teamMessages } from "../Notification/notification.messages";
import { disconnectUser } from "../Realtime/realtime.hub";
import { recordAudit } from "../Audit/audit.service";
import { sendEmail } from "../../utils/sendEmail";
import { teamInvitationEmail } from "../../utils/emailTemplates";
import { sha256Hex } from "../../common/security/hash";
import { AppError } from "../../common/errors/app-error";
import { Actor } from "../../common/types/actor";
import type { Language } from "../../common/i18n/arabic";
import { env } from "../../config/env";
import logger from "../../utils/logger";

/**
 * A restaurant's team: its owner invites staff by email, staff accept with the
 * link, and from then on run the restaurant's orders, menu, branch hours and
 * complaints - never its money and never its team (see `Reach`). An
 * administrator hands a restaurant to its owner the same way (an owner
 * invitation), which is also how an approved request to join ends.
 *
 * Accepting with a customer account turns it into a restaurant (vendor)
 * account, which can no longer place orders - so the client must confirm that
 * with `switchAccount: true`.
 */

export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Staff plus open staff invitations, per restaurant. */
export const MAX_TEAM = 20;

const RESTAURANT_NOT_FOUND = () => AppError.notFound("Restaurant not found", "RESTAURANT_NOT_FOUND");
const INVITATION_NOT_FOUND = () => AppError.notFound("This invitation does not exist or was already used", "INVITATION_NOT_FOUND");

export interface Person {
    _id: string;
    userName: string;
    email: string;
    phone: string | null;
}

export interface InvitationResponse {
    _id: string;
    email: string;
    kind: InvitationKind;
    expiresAt: string;
    expired: boolean;
    createdAt: string;
}

export interface TeamResponse {
    restaurant: { _id: string; name: string; nameAr: string | null };
    owner: Person | null;
    staff: Array<Person & { joinedAt: string }>;
    invitations: InvitationResponse[];
    limit: number;
}

const toInvitation = (i: InvitationRecord): InvitationResponse => ({
    _id: String(i._id),
    email: i.email,
    kind: i.kind,
    expiresAt: i.expiresAt.toISOString(),
    expired: i.expiresAt.getTime() <= Date.now(),
    createdAt: i.createdAt.toISOString(),
});

const personOf = (u: { _id: unknown; userName: string; email: string; phone?: string | null }): Person => ({
    _id: String(u._id),
    userName: u.userName,
    email: u.email,
    phone: u.phone || null,
});

/** The owner and administrators manage the team; staff are told it is the owner's. */
async function teamRestaurant(actor: Actor, restaurantId: string): Promise<RestaurantRecord> {
    const restaurant = await restaurantInReach(actor, restaurantId, "own");
    if (!restaurant) throw RESTAURANT_NOT_FOUND();
    return restaurant;
}

/* ------------------------------------------------------------------ read */

export async function getTeam(actor: Actor, restaurantId: string): Promise<{ team: TeamResponse }> {
    const restaurant = await teamRestaurant(actor, restaurantId);
    const [members, invitations] = await Promise.all([teamRepository.membersOf(restaurantId), teamRepository.invitationsOf(restaurantId)]);
    const people = await authRepository.findManyByIds([...members.map((m) => m.userId), ...(restaurant.ownerId ? [restaurant.ownerId] : [])]);
    const byId = new Map(people.map((p) => [String(p._id), p]));
    const owner = restaurant.ownerId ? byId.get(String(restaurant.ownerId)) : undefined;
    return {
        team: {
            restaurant: { _id: String(restaurant._id), name: restaurant.name, nameAr: restaurant.nameAr ?? null },
            owner: owner ? personOf(owner) : null,
            staff: members.flatMap((m) => {
                const person = byId.get(String(m.userId));
                return person ? [{ ...personOf(person), joinedAt: m.createdAt.toISOString() }] : [];
            }),
            // A handover to a new owner is the administrators' business, not the current owner's.
            invitations: invitations.filter((i) => actor.role === "admin" || i.kind === "staff").map(toInvitation),
            limit: MAX_TEAM,
        },
    };
}

/* ----------------------------------------------------------- invitations */

/**
 * Opens (or renews) an invitation and emails its link. Only the link's digest
 * is kept. When the email cannot be sent the invitation is withdrawn again, so
 * a link nobody received is never left open.
 */
async function issueInvitation(
    actor: Actor,
    restaurant: RestaurantRecord,
    email: string,
    kind: InvitationKind,
    options: { joinRequestId?: string; language?: Language } = {}
): Promise<{ invitation: InvitationRecord; sent: boolean }> {
    const token = randomBytes(24).toString("base64url");
    const { invitation, previous } = await teamRepository.saveInvitation({
        restaurantId: String(restaurant._id),
        email,
        kind,
        codeDigest: sha256Hex(token),
        expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
        invitedBy: actor.id,
        ...(options.joinRequestId ? { joinRequestId: options.joinRequestId } : {}),
    });
    const account = await authRepository.findByEmail(email);
    const language = account?.language ?? options.language ?? "en";
    const link = `${env.CLIENT_URL}/team/join?token=${encodeURIComponent(token)}`;
    const mail = teamInvitationEmail(link, language === "ar" && restaurant.nameAr ? restaurant.nameAr : restaurant.name, kind, language);
    const sent = await sendEmail({ to: email, subject: mail.subject, html: mail.html });
    if (!sent) {
        // A link nobody received is never left open; a renewed one gets its earlier link back.
        if (previous) await teamRepository.restoreInvitation(invitation._id, previous);
        else await teamRepository.deleteInvitation(String(invitation._id), String(restaurant._id));
        logger.warn(`The ${kind} invitation for restaurant ${restaurant._id} could not be emailed`);
    }
    return { invitation, sent };
}

/** Who may be invited at all: not an administrator or driver account. */
async function assertInvitable(email: string, restaurant: RestaurantRecord): Promise<void> {
    const account = await authRepository.findByEmail(email);
    if (!account) return;
    if (account.role === "admin" || account.role === "driver") {
        throw AppError.conflict("This address belongs to an administrator or driver account, which cannot join a restaurant", "ROLE_CONFLICT");
    }
    if (restaurant.ownerId && String(restaurant.ownerId) === String(account._id)) {
        throw AppError.conflict("This person already owns the restaurant", "ALREADY_OWNER");
    }
}

export async function inviteStaff(actor: Actor, restaurantId: string, email: string): Promise<{ message: string; invitation: InvitationResponse }> {
    const restaurant = await teamRestaurant(actor, restaurantId);
    await assertInvitable(email, restaurant);
    const account = await authRepository.findByEmail(email);
    if (account && (await teamRepository.isMember(restaurantId, String(account._id)))) {
        throw AppError.conflict("This person is already on the team", "ALREADY_STAFF");
    }
    const open = (await teamRepository.invitationsOf(restaurantId)).filter((i) => i.kind === "staff" && i.expiresAt.getTime() > Date.now() && i.email !== email).length;
    if ((await teamRepository.countMembers(restaurantId)) + open >= MAX_TEAM) {
        throw AppError.conflict(`A restaurant's team holds at most ${MAX_TEAM} people, invitations included`, "TEAM_FULL");
    }

    const { invitation, sent } = await issueInvitation(actor, restaurant, email, "staff");
    if (!sent) throw new AppError("Could not send the invitation email, please try again later", 502, "EMAIL_SEND_FAILED");
    await recordAudit(actor, "restaurant.staff.invite", "restaurant", restaurantId, ["email"]);
    return { message: "Invitation sent", invitation: toInvitation(invitation) };
}

/**
 * Administrators hand a restaurant to the person who will own it. Any earlier
 * owner invitation for the restaurant is withdrawn - there is one open
 * handover at a time. `sent: false` when the email could not go out (nothing
 * is left open then; send it again).
 */
export async function inviteOwner(
    actor: Actor,
    restaurantId: string,
    email: string,
    options: { joinRequestId?: string; language?: Language } = {}
): Promise<{ invitation: InvitationResponse | null; sent: boolean }> {
    const restaurant = await restaurantRepository.findById(restaurantId);
    if (!restaurant) throw RESTAURANT_NOT_FOUND();
    await assertInvitable(email, restaurant);
    const earlier = await teamRepository.findOpenOwnerInvitation(restaurantId);
    const { invitation, sent } = await issueInvitation(actor, restaurant, email, "owner", options);
    // The earlier handover is withdrawn only once the new one is on its way.
    if (sent && earlier && earlier.email !== email) await teamRepository.deleteInvitation(String(earlier._id), restaurantId);
    if (sent) await recordAudit(actor, "restaurant.owner.invite", "restaurant", restaurantId, ["email"]);
    return { invitation: sent ? toInvitation(invitation) : null, sent };
}

export async function sendOwnerInvitation(actor: Actor, restaurantId: string, email: string): Promise<{ message: string; invitation: InvitationResponse }> {
    const { invitation, sent } = await inviteOwner(actor, restaurantId, email);
    if (!sent || !invitation) throw new AppError("Could not send the invitation email, please try again later", 502, "EMAIL_SEND_FAILED");
    return { message: "Invitation sent", invitation };
}

export async function cancelInvitation(actor: Actor, restaurantId: string, invitationId: string): Promise<{ message: string }> {
    await teamRestaurant(actor, restaurantId);
    const invitation = (await teamRepository.invitationsOf(restaurantId)).find((i) => String(i._id) === invitationId);
    // An owner handover is withdrawn by administrators only.
    if (!invitation || (invitation.kind === "owner" && actor.role !== "admin")) {
        throw AppError.notFound("Invitation not found", "INVITATION_NOT_FOUND");
    }
    await teamRepository.deleteInvitation(invitationId, restaurantId);
    await recordAudit(actor, `restaurant.${invitation.kind}.invite.cancel`, "restaurant", restaurantId, ["email"]);
    return { message: "Invitation withdrawn" };
}

/* --------------------------------------------------------------- members */

/**
 * Takes someone off the team: the owner or an administrator removing them, or
 * a staff member leaving. Their live connection is closed so it reconnects
 * without the restaurant's order rooms.
 */
export async function removeMember(actor: Actor, restaurantId: string, userId: string): Promise<{ message: string }> {
    const leaving = actor.role === "vendor" && actor.id === userId;
    const restaurant = leaving ? await restaurantRepository.findById(restaurantId) : await teamRestaurant(actor, restaurantId);
    if (!restaurant) throw RESTAURANT_NOT_FOUND();
    if (!(await teamRepository.removeMember(restaurantId, userId))) {
        throw AppError.notFound(leaving ? "You are not on this restaurant's team" : "This person is not on the team", leaving ? "RESTAURANT_NOT_FOUND" : "MEMBER_NOT_FOUND");
    }
    await disconnectUser(userId);
    await recordAudit(actor, leaving ? "restaurant.staff.leave" : "restaurant.staff.remove", "restaurant", restaurantId, ["staff"]);

    const named = { en: restaurant.name, ar: restaurant.nameAr };
    if (leaving) {
        const me = await authRepository.findById(userId);
        if (restaurant.ownerId && me) await notifyUser(String(restaurant.ownerId), "team.left", teamMessages.left(me.userName, named), { restaurantId });
        return { message: "You left the team" };
    }
    await notifyUser(userId, "team.removed", teamMessages.removed(named), { restaurantId });
    return { message: "Removed from the team" };
}

/* ------------------------------------------------------ the invited side */

async function liveInvitation(token: string): Promise<InvitationRecord> {
    const invitation = await teamRepository.findInvitationByDigest(sha256Hex(token));
    if (!invitation) throw INVITATION_NOT_FOUND();
    return invitation;
}

/** What a link is for, before signing in: which restaurant, in what capacity, for which address. */
export async function previewInvitation(token: string): Promise<{
    invitation: { kind: InvitationKind; email: string; expiresAt: string; expired: boolean; restaurant: { _id: string; name: string; nameAr: string | null; logo: string | null } };
}> {
    const invitation = await liveInvitation(token);
    const restaurant = await restaurantRepository.findById(String(invitation.restaurantId));
    if (!restaurant) throw INVITATION_NOT_FOUND();
    return {
        invitation: {
            kind: invitation.kind,
            email: maskEmail(invitation.email),
            expiresAt: invitation.expiresAt.toISOString(),
            expired: invitation.expiresAt.getTime() <= Date.now(),
            restaurant: { _id: String(restaurant._id), name: restaurant.name, nameAr: restaurant.nameAr ?? null, logo: restaurant.logo?.url ?? null },
        },
    };
}

/**
 * Accepts an invitation with the signed-in account, which must be the one the
 * invitation was sent to. Every check runs before the link is used up; the
 * link is then taken exactly once, so two taps cannot join twice.
 */
export async function acceptInvitation(
    userId: string,
    input: { token: string; switchAccount?: boolean }
): Promise<{ message: string; access: InvitationKind; restaurant: RestaurantResponse; user: PublicUser }> {
    const invitation = await liveInvitation(input.token);
    if (invitation.expiresAt.getTime() <= Date.now()) throw AppError.conflict("This invitation has expired - ask for a new one", "INVITATION_EXPIRED");

    const user = await authRepository.findById(userId);
    if (!user) throw AppError.unauthorized("User no longer exists", "USER_NOT_FOUND");
    if (user.email.toLowerCase() !== invitation.email) {
        throw AppError.forbidden(`This invitation was sent to ${maskEmail(invitation.email)} - sign in with that address to accept it`, "INVITATION_EMAIL_MISMATCH");
    }
    if (user.role === "admin" || user.role === "driver") {
        throw AppError.conflict("Administrator and driver accounts cannot join a restaurant", "ROLE_CONFLICT");
    }
    const restaurantId = String(invitation.restaurantId);
    const restaurant = await restaurantRepository.findById(restaurantId);
    if (!restaurant) throw INVITATION_NOT_FOUND();
    if (invitation.kind === "staff" && restaurant.ownerId && String(restaurant.ownerId) === userId) {
        throw AppError.conflict("You already own this restaurant", "ALREADY_OWNER");
    }

    const switching = user.role === "customer";
    if (switching) {
        if (input.switchAccount !== true) {
            throw AppError.conflict(
                "Accepting turns this account into a restaurant account, which can no longer place orders. Send switchAccount: true to go ahead, or sign up with another address for ordering.",
                "ACCOUNT_SWITCH_REQUIRED"
            );
        }
        if ((await orderRepository.countActiveForCustomer(user._id)) > 0) {
            throw AppError.conflict("You have an order in progress - accept once it is finished", "ACTIVE_ORDERS");
        }
        if ((await walletRepository.balance(user._id, "money")) !== 0) {
            throw AppError.conflict("Your wallet still holds money - use it up before turning this into a restaurant account", "WALLET_NOT_EMPTY");
        }
        const points = await walletRepository.balance(user._id, "points");
        if (points > 0) {
            throw AppError.conflict(`You still have ${points} loyalty points - redeem them before turning this into a restaurant account`, "WALLET_NOT_EMPTY");
        }
    }

    // Used up exactly once.
    const taken = await teamRepository.consumeInvitation(sha256Hex(input.token));
    if (!taken) throw INVITATION_NOT_FOUND();

    const self: Actor = { id: userId, role: user.role };
    let after = user;
    if (switching) {
        const changed = await authRepository.updateRole(userId, "vendor");
        if (changed) after = changed.after;
        // Live connections carry the role they were opened with: make them reconnect.
        await disconnectUser(userId);
        await recordAudit(self, "user.role.update", "user", userId, ["role"]);
    }

    let current = restaurant;
    if (taken.kind === "staff") {
        await teamRepository.addMember(restaurantId, userId, String(taken.invitedBy));
        await recordAudit({ id: userId, role: "vendor" }, "restaurant.staff.join", "restaurant", restaurantId, ["staff"]);
    } else {
        current = (await restaurantRepository.updateById(restaurantId, { ownerId: new Types.ObjectId(userId) })) ?? restaurant;
        await teamRepository.removeMember(restaurantId, userId);
        // The previous owner is out: their open connections must not keep the restaurant's order rooms.
        if (restaurant.ownerId && String(restaurant.ownerId) !== userId) await disconnectUser(String(restaurant.ownerId));
        await recordAudit({ id: userId, role: "vendor" }, "restaurant.owner.accept", "restaurant", restaurantId, ["ownerId"]);
    }

    if (String(taken.invitedBy) !== userId) {
        await notifyUser(String(taken.invitedBy), "team.joined", teamMessages.joined(user.userName, { en: restaurant.name, ar: restaurant.nameAr }, taken.kind === "owner"), { restaurantId });
    }
    logger.info(`User ${userId} joined restaurant ${restaurantId} as ${taken.kind}`);
    return {
        message: taken.kind === "owner" ? "The restaurant is yours" : "You joined the team",
        access: taken.kind,
        restaurant: toRestaurantResponse(current, { forManagement: true, access: taken.kind }),
        user: toPublicUser(after),
    };
}
