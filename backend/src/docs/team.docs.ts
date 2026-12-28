import { failure, op, pagingQuery, paginationExample } from "./builder";
import { TEAM_NOTE } from "./restaurant.docs";

/**
 * A restaurant's team (owner + staff, joined by emailed invitation) and the
 * public "partner with us" requests that become restaurants.
 */

const restaurantId = "665f1a119a3e4d0012ab3601";
const person = { _id: "665f1a119a3e4d0012ab3401", userName: "amina", email: "amina@nileburger.example", phone: "+201001234567" };
const invitation = {
    _id: "665f9a119a3e4d0012ab9a01",
    email: "omar@nileburger.example",
    kind: "staff",
    expiresAt: "2026-03-08T10:00:00.000Z",
    expired: false,
    createdAt: "2026-03-01T10:00:00.000Z",
};
const team = {
    restaurant: { _id: restaurantId, name: "Nile Burger House", nameAr: "بيت برجر النيل" },
    owner: person,
    staff: [{ _id: "665f1a119a3e4d0012ab3402", userName: "kareem", email: "kareem@nileburger.example", phone: null, joinedAt: "2026-02-20T09:00:00.000Z" }],
    invitations: [invitation],
    limit: 20,
};
const managedRestaurant = {
    _id: restaurantId,
    name: "Nile Burger House",
    nameAr: "بيت برجر النيل",
    slug: "nile-burger-house",
    descriptionAr: null,
    logo: null,
    cover: null,
    cuisines: ["burgers"],
    isActive: false,
    rating: { average: 0, count: 0 },
    serviceRating: { average: 0, count: 0, stars: [0, 0, 0, 0, 0] },
    ownerId: "665f1a119a3e4d0012ab3403",
    access: "staff",
    createdAt: "2026-03-01T10:00:00.000Z",
    updatedAt: "2026-03-01T10:00:00.000Z",
};
const { access: _access, ...newRestaurant } = managedRestaurant;
const user = {
    _id: "665f1a119a3e4d0012ab3403",
    userName: "omar",
    email: "omar@nileburger.example",
    role: "vendor",
    isConfirmed: true,
    language: "ar",
    phoneVerified: false,
    hasPassword: true,
    linkedAccounts: [],
    smsNotifications: true,
    createdAt: "2026-01-10T10:00:00.000Z",
};

const restaurantNotFound = failure("RESTAURANT_NOT_FOUND - no such restaurant, or not yours", "RESTAURANT_NOT_FOUND", "Restaurant not found");
const ownerOnly = failure("FORBIDDEN - wrong role; OWNER_ONLY - you are on the staff, and the team is the owner's", "OWNER_ONLY", "Only the restaurant's owner can do this");
const emailFailed = failure("EMAIL_SEND_FAILED - the invitation email could not be sent; nothing was left open - try again", "EMAIL_SEND_FAILED", "Could not send the invitation email, please try again later");
const notInvitable = failure(
    "ROLE_CONFLICT - the address belongs to an administrator or driver account; ALREADY_OWNER - that person owns the restaurant; " +
        "ALREADY_STAFF - already on the team; TEAM_FULL - 20 people (staff plus open invitations) already",
    "ALREADY_STAFF",
    "This person is already on the team"
);
const invitationNotFound = failure("INVITATION_NOT_FOUND - unknown link, already used, or withdrawn", "INVITATION_NOT_FOUND", "This invitation does not exist or was already used");

const inviteNote =
    "The invited address gets an email with a link to `${CLIENT_URL}/team/join?token=...`, valid 7 days. Inviting the same " +
    "address again sends a fresh link (the old one stops working - unless the new email cannot be sent, then the old link stays). Only a digest of the link is stored. Recorded in the audit " +
    "log as field names only. At most 30 invitation emails an hour per client.";

export const teamDocs = {
    "/team/restaurants/{restaurantId}": {
        get: op({
            tag: "Team",
            summary: "A restaurant's team",
            description:
                "The owner, the staff, and open invitations (an expired one shows `expired: true` until it is sent again or withdrawn). " +
                "An invitation to a NEW OWNER is shown to administrators only. " +
                TEAM_NOTE,
            roles: ["admin", "vendor"],
            params: [{ name: "restaurantId" }],
            ok: { description: "The team", example: { team } },
            errors: { 403: ownerOnly, 404: restaurantNotFound },
        }),
    },

    "/team/restaurants/{restaurantId}/invitations": {
        post: op({
            tag: "Team",
            summary: "Invite someone to the staff",
            description: `${inviteNote} Staff can run orders, the menu, branch details and hours, complaints and reviews - not money and not the team.`,
            roles: ["admin", "vendor"],
            params: [{ name: "restaurantId" }],
            body: { example: { email: "omar@nileburger.example" } },
            ok: { status: 201, description: "Sent", example: { message: "Invitation sent", invitation } },
            errors: { 403: ownerOnly, 404: restaurantNotFound, 409: notInvitable, 429: failure("RATE_LIMITED - too many invitations from this client", "RATE_LIMITED", "Too many requests, please try again later"), 502: emailFailed },
        }),
    },

    "/team/restaurants/{restaurantId}/owner-invitation": {
        post: op({
            tag: "Team",
            summary: "Hand a restaurant to its owner",
            description:
                `${inviteNote} When accepted, the person becomes the restaurant's owner (\`ownerId\`) - replacing any current owner - ` +
                "and stops being on its staff if they were. One open handover per restaurant: a new one withdraws the last.",
            roles: ["admin"],
            params: [{ name: "restaurantId" }],
            body: { example: { email: "amina@nileburger.example" } },
            ok: { status: 201, description: "Sent", example: { message: "Invitation sent", invitation: { ...invitation, kind: "owner", email: "amina@nileburger.example" } } },
            errors: { 404: restaurantNotFound, 409: failure("ROLE_CONFLICT / ALREADY_OWNER - see the staff invitation", "ALREADY_OWNER", "This person already owns the restaurant"), 502: emailFailed },
        }),
    },

    "/team/restaurants/{restaurantId}/invitations/{invitationId}": {
        delete: op({
            tag: "Team",
            summary: "Withdraw an invitation",
            description: "Its link stops working. An owner handover can be withdrawn by administrators only.",
            roles: ["admin", "vendor"],
            params: [{ name: "restaurantId" }, { name: "invitationId" }],
            ok: { description: "Withdrawn", example: { message: "Invitation withdrawn" } },
            errors: { 403: ownerOnly, 404: failure("RESTAURANT_NOT_FOUND / INVITATION_NOT_FOUND", "INVITATION_NOT_FOUND", "Invitation not found") },
        }),
    },

    "/team/restaurants/{restaurantId}/members/{userId}": {
        delete: op({
            tag: "Team",
            summary: "Remove someone from the staff, or leave",
            description:
                "The owner or an administrator removes a staff member (who is notified), or a staff member sends their own id to " +
                "leave (the owner is notified). Either way that person's open connections are closed, so their app reconnects " +
                "without the restaurant's live orders.",
            roles: ["admin", "vendor"],
            params: [{ name: "restaurantId" }, { name: "userId" }],
            ok: { description: "Done", example: { message: "Removed from the team" } },
            errors: { 403: ownerOnly, 404: failure("RESTAURANT_NOT_FOUND / MEMBER_NOT_FOUND - not on this team", "MEMBER_NOT_FOUND", "This person is not on the team") },
        }),
    },

    "/team/invitations/preview": {
        get: op({
            tag: "Team",
            summary: "What an invitation link is for",
            description:
                "For the screen the link opens, before signing in: the restaurant, the capacity (`staff` / `owner`), and the " +
                "invited address, masked. `expired: true` - ask for a new one. Failed look-ups count towards a limit of 10 per 15 minutes per client.",
            query: [{ name: "token", schema: { type: "string", minLength: 20 }, required: true, description: "The `token` from the link" }],
            ok: {
                description: "The invitation",
                example: {
                    invitation: {
                        kind: "staff",
                        email: "o****@nileburger.example",
                        expiresAt: "2026-03-08T10:00:00.000Z",
                        expired: false,
                        restaurant: { _id: restaurantId, name: "Nile Burger House", nameAr: "بيت برجر النيل", logo: null },
                    },
                },
            },
            errors: { 404: invitationNotFound },
        }),
    },

    "/team/invitations/accept": {
        post: op({
            tag: "Team",
            summary: "Accept an invitation",
            description:
                "Signed in with the INVITED address (sign up first if needed). A customer account becomes a restaurant (vendor) " +
                "account, which can no longer order - so the client must confirm with `switchAccount: true`, and it is refused " +
                "while the customer has an order in progress or money or loyalty points in the wallet. Administrator and driver accounts cannot join. " +
                "The link works once. Staff join the team; an owner invitation makes the account the restaurant's owner.",
            roles: ["customer", "vendor"],
            body: { example: { token: "q3Jb0dV8m2Yx5Lk9Rt1Wn6Pz4Hc7Fs0A", switchAccount: true } },
            ok: { description: "Joined", example: { message: "You joined the team", access: "staff", restaurant: managedRestaurant, user } },
            errors: {
                403: failure("INVITATION_EMAIL_MISMATCH - you are signed in with another address than the one invited", "INVITATION_EMAIL_MISMATCH", "This invitation was sent to o****@nileburger.example - sign in with that address to accept it"),
                404: invitationNotFound,
                409: failure(
                    "INVITATION_EXPIRED - ask for a new one; ACCOUNT_SWITCH_REQUIRED - a customer account must confirm with switchAccount: true; " +
                        "ACTIVE_ORDERS / WALLET_NOT_EMPTY - finish the order, use the wallet first; ROLE_CONFLICT - administrator or driver account; " +
                        "ALREADY_OWNER - you own this restaurant",
                    "ACCOUNT_SWITCH_REQUIRED",
                    "Accepting turns this account into a restaurant account, which can no longer place orders. Send switchAccount: true to go ahead, or sign up with another address for ordering."
                ),
            },
        }),
    },
};

const joinRequest = {
    _id: "665fab119a3e4d0012abab01",
    restaurantName: "Koshary El Tahrir",
    restaurantNameAr: "كشري التحرير",
    cuisines: ["egyptian"],
    city: "Cairo",
    branchCount: 3,
    contactName: "Hassan Ali",
    email: "hassan@koshary.example",
    phone: "+201112223334",
    message: "Three branches downtown, open till 3am.",
    language: "ar",
    status: "pending",
    decidedBy: null,
    decidedAt: null,
    rejectionReason: null,
    restaurantId: null,
    createdAt: "2026-03-01T10:00:00.000Z",
};
const requestNotFound = failure("JOIN_REQUEST_NOT_FOUND", "JOIN_REQUEST_NOT_FOUND", "Request not found");
const decided = failure("JOIN_REQUEST_DECIDED - already approved or declined", "JOIN_REQUEST_DECIDED", "This request has already been decided");

export const joinRequestDocs = {
    "/join-requests": {
        post: op({
            tag: "Join requests",
            summary: "Ask to join the platform",
            description:
                "The public \"partner with us\" form. `cuisines` 1-5 of the platform's cuisines; `language` (en | ar) is the " +
                "language we email you in. One open request per email address. A receipt is emailed. At most 5 an hour per client.",
            body: {
                example: {
                    restaurantName: "Koshary El Tahrir",
                    restaurantNameAr: "كشري التحرير",
                    cuisines: ["egyptian"],
                    city: "Cairo",
                    branchCount: 3,
                    contactName: "Hassan Ali",
                    email: "hassan@koshary.example",
                    phone: "+201112223334",
                    message: "Three branches downtown, open till 3am.",
                    language: "ar",
                },
            },
            ok: { status: 201, description: "Received", example: { message: "Thank you - we will review your request and reply by email", request: { _id: joinRequest._id, status: "pending", createdAt: joinRequest.createdAt } } },
            errors: {
                409: failure("JOIN_REQUEST_PENDING - a request from this address is already being reviewed", "JOIN_REQUEST_PENDING", "A request from this email address is already being reviewed - we will reply by email"),
                429: failure("RATE_LIMITED", "RATE_LIMITED", "Too many requests, please try again later"),
            },
        }),
        get: op({
            tag: "Join requests",
            summary: "Requests to join",
            description: "Newest first, with `pending` - how many await a decision (for a badge).",
            roles: ["admin"],
            query: [
                ...pagingQuery(),
                { name: "status", schema: { type: "string", enum: ["pending", "approved", "rejected"] } },
                { name: "q", schema: { type: "string", minLength: 2 }, description: "Restaurant, contact, email or city contains" },
            ],
            ok: { description: "One page", example: { requests: [joinRequest], pending: 4, pagination: paginationExample } },
        }),
    },

    "/join-requests/{id}": {
        get: op({
            tag: "Join requests",
            summary: "One request",
            roles: ["admin"],
            params: [{ name: "id" }],
            ok: { description: "The request", example: { request: joinRequest } },
            errors: { 404: requestNotFound },
        }),
    },

    "/join-requests/{id}/approve": {
        post: op({
            tag: "Join requests",
            summary: "Approve - create the restaurant and invite its owner",
            description:
                "Creates the restaurant UNLISTED, from the request (`name`, `nameAr`, `cuisines` and `commissionRate` may correct it), " +
                "and emails the applicant an owner invitation (see Team). They add branches and a menu; an administrator lists it " +
                "(PATCH /restaurants/{id} isActive). `invitationSent: false` - the email failed; send it again with " +
                "POST /team/restaurants/{restaurantId}/owner-invitation.",
            roles: ["admin"],
            params: [{ name: "id" }],
            body: { example: { commissionRate: 0.12 }, required: false },
            ok: {
                description: "Approved",
                example: {
                    message: "Approved - the owner has been invited",
                    request: { ...joinRequest, status: "approved", decidedBy: "665f1a119a3e4d0012ab3400", decidedAt: "2026-03-02T09:00:00.000Z", restaurantId },
                    restaurant: { ...newRestaurant, name: "Koshary El Tahrir", nameAr: "كشري التحرير", slug: "koshary-el-tahrir", cuisines: ["egyptian"], ownerId: null, commissionRate: 0.12 },
                    invitation: { ...invitation, kind: "owner", email: joinRequest.email },
                    invitationSent: true,
                },
            },
            errors: { 404: requestNotFound, 409: failure("JOIN_REQUEST_DECIDED - already decided; ROLE_CONFLICT - the address is an administrator or driver account", "JOIN_REQUEST_DECIDED", "This request has already been decided") },
        }),
    },

    "/join-requests/{id}/reject": {
        post: op({
            tag: "Join requests",
            summary: "Decline",
            description: "The applicant is emailed the `reason` (3-500 characters). They may send a new request afterwards.",
            roles: ["admin"],
            params: [{ name: "id" }],
            body: { example: { reason: "We do not deliver to Helwan yet - we will contact you when we do." } },
            ok: { description: "Declined", example: { message: "Declined - the applicant has been emailed", request: { ...joinRequest, status: "rejected", rejectionReason: "We do not deliver to Helwan yet - we will contact you when we do." } } },
            errors: { 404: requestNotFound, 409: decided },
        }),
    },
};
