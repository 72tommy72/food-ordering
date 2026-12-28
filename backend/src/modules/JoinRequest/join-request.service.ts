import { joinRequestRepository, JoinRequestRecord } from "./join-request.repository";
import { JoinRequestStatus } from "./join-request.model";
import { Cuisine, RestaurantResponse } from "../Restaurant/restaurant.types";
import { createRestaurant } from "../Restaurant/restaurant.service";
import { inviteOwner, InvitationResponse } from "../Team/team.service";
import { authRepository } from "../Auth/auth.repository";
import { recordAudit } from "../Audit/audit.service";
import { arabicValue } from "../../common/i18n/arabic";
import { sendEmail } from "../../utils/sendEmail";
import { joinRequestDeclinedEmail, joinRequestReceivedEmail } from "../../utils/emailTemplates";
import { AppError } from "../../common/errors/app-error";
import { Actor } from "../../common/types/actor";
import { PaginationMeta, PaginationParams } from "../../common/http/pagination";
import logger from "../../utils/logger";

/**
 * Restaurants asking to join the platform. Anyone may ask (one open request
 * per email address); an administrator approves - the restaurant is created
 * UNLISTED and its owner is emailed an invitation, so they set up branches and
 * a menu before an administrator lists it - or declines with a reason.
 */

export interface SubmitJoinRequestInput {
    restaurantName: string;
    restaurantNameAr?: string | null;
    cuisines: Cuisine[];
    city: string;
    branchCount?: number;
    contactName: string;
    email: string;
    phone: string;
    message?: string;
    language?: "en" | "ar";
}

export interface ApproveJoinRequestInput {
    name?: string;
    nameAr?: string | null;
    cuisines?: Cuisine[];
    commissionRate?: number | null;
}

export interface JoinRequestResponse {
    _id: string;
    restaurantName: string;
    restaurantNameAr: string | null;
    cuisines: Cuisine[];
    city: string;
    branchCount: number;
    contactName: string;
    email: string;
    phone: string;
    message: string | null;
    language: "en" | "ar";
    status: JoinRequestStatus;
    decidedBy: string | null;
    decidedAt: string | null;
    rejectionReason: string | null;
    restaurantId: string | null;
    createdAt: string;
}

const toResponse = (r: JoinRequestRecord): JoinRequestResponse => ({
    _id: String(r._id),
    restaurantName: r.restaurantName,
    restaurantNameAr: r.restaurantNameAr ?? null,
    cuisines: [...(r.cuisines ?? [])],
    city: r.city,
    branchCount: r.branchCount ?? 1,
    contactName: r.contactName,
    email: r.email,
    phone: r.phone,
    message: r.message ?? null,
    language: r.language ?? "en",
    status: r.status,
    decidedBy: r.decidedBy ? String(r.decidedBy) : null,
    decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
    rejectionReason: r.rejectionReason ?? null,
    restaurantId: r.restaurantId ? String(r.restaurantId) : null,
    createdAt: r.createdAt.toISOString(),
});

const NOT_FOUND = () => AppError.notFound("Request not found", "JOIN_REQUEST_NOT_FOUND");
const DECIDED = () => AppError.conflict("This request has already been decided", "JOIN_REQUEST_DECIDED");

/** The public form. The applicant is emailed a receipt; nothing about the request is echoed back but its id. */
export async function submitJoinRequest(input: SubmitJoinRequestInput): Promise<{ message: string; request: { _id: string; status: JoinRequestStatus; createdAt: string } }> {
    if (await joinRequestRepository.hasPendingFor(input.email)) {
        throw AppError.conflict("A request from this email address is already being reviewed - we will reply by email", "JOIN_REQUEST_PENDING");
    }
    const created = await joinRequestRepository.create({
        restaurantName: input.restaurantName,
        restaurantNameAr: arabicValue(input.restaurantNameAr),
        cuisines: [...new Set(input.cuisines)],
        city: input.city,
        branchCount: input.branchCount ?? 1,
        contactName: input.contactName,
        email: input.email,
        phone: input.phone,
        ...(input.message ? { message: input.message } : {}),
        language: input.language ?? "en",
    });
    // The receipt carries nothing the sender typed: the public form cannot make the platform mail chosen words to any address.
    const mail = joinRequestReceivedEmail(created.language);
    if (!(await sendEmail({ to: created.email, subject: mail.subject, html: mail.html }))) logger.warn(`Join request ${created._id}: the receipt could not be emailed`);
    logger.info(`Join request ${created._id} received`);
    return { message: "Thank you - we will review your request and reply by email", request: { _id: String(created._id), status: created.status, createdAt: created.createdAt.toISOString() } };
}

export async function listJoinRequests(query: PaginationParams & { status?: JoinRequestStatus; q?: string }): Promise<{ requests: JoinRequestResponse[]; pending: number; pagination: PaginationMeta }> {
    const [page, pending] = await Promise.all([joinRequestRepository.page(query), joinRequestRepository.countPending()]);
    return { requests: page.items.map(toResponse), pending, pagination: page.meta };
}

export async function getJoinRequest(id: string): Promise<{ request: JoinRequestResponse }> {
    const request = await joinRequestRepository.findById(id);
    if (!request) throw NOT_FOUND();
    return { request: toResponse(request) };
}

/**
 * Approves a request: the restaurant is created unlisted (the administrator
 * may correct its name, cuisines and commission on the way) and the applicant
 * is invited to own it. The decision is taken once - a second approval, or an
 * approval racing a decline, answers 409.
 */
export async function approveJoinRequest(
    actor: Actor,
    id: string,
    input: ApproveJoinRequestInput
): Promise<{ message: string; request: JoinRequestResponse; restaurant: RestaurantResponse; invitation: InvitationResponse | null; invitationSent: boolean }> {
    const request = await joinRequestRepository.findById(id);
    if (!request) throw NOT_FOUND();
    if (request.status !== "pending") throw DECIDED();
    const account = await authRepository.findByEmail(request.email);
    if (account && (account.role === "admin" || account.role === "driver")) {
        throw AppError.conflict("The applicant's address belongs to an administrator or driver account, which cannot own a restaurant", "ROLE_CONFLICT");
    }

    if (!(await joinRequestRepository.decide(id, { status: "approved", decidedBy: actor.id }))) throw DECIDED();

    let restaurant: RestaurantResponse;
    try {
        ({ restaurant } = await createRestaurant(
            actor,
            {
                name: input.name ?? request.restaurantName,
                nameAr: input.nameAr !== undefined ? input.nameAr : request.restaurantNameAr ?? null,
                cuisines: input.cuisines ?? request.cuisines,
                isActive: false,
                ...(input.commissionRate !== undefined ? { commissionRate: input.commissionRate } : {}),
            },
            {}
        ));
    } catch (error) {
        await joinRequestRepository.reopen(id);
        throw error;
    }
    const linked = (await joinRequestRepository.linkRestaurant(id, restaurant._id)) ?? request;
    const { invitation, sent } = await inviteOwner(actor, restaurant._id, request.email, { joinRequestId: id, language: request.language });
    await recordAudit(actor, "join_request.approve", "join_request", id, ["status", "restaurantId", ...Object.keys(input)]);
    return {
        message: sent ? "Approved - the owner has been invited" : "Approved, but the invitation email could not be sent - send it again from the restaurant's team",
        request: toResponse(linked),
        restaurant,
        invitation,
        invitationSent: sent,
    };
}

/** Declines a request; the applicant is emailed the reason. */
export async function rejectJoinRequest(actor: Actor, id: string, reason: string): Promise<{ message: string; request: JoinRequestResponse }> {
    const request = await joinRequestRepository.findById(id);
    if (!request) throw NOT_FOUND();
    const decided = await joinRequestRepository.decide(id, { status: "rejected", decidedBy: actor.id, rejectionReason: reason });
    if (!decided) throw DECIDED();
    const mail = joinRequestDeclinedEmail(decided.language === "ar" && decided.restaurantNameAr ? decided.restaurantNameAr : decided.restaurantName, reason, decided.language);
    if (!(await sendEmail({ to: decided.email, subject: mail.subject, html: mail.html }))) logger.warn(`Join request ${id}: the decision could not be emailed`);
    await recordAudit(actor, "join_request.reject", "join_request", id, ["status", "rejectionReason"]);
    return { message: "Declined - the applicant has been emailed", request: toResponse(decided) };
}
