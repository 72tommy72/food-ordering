import type { UserRole } from "../../modules/Auth/auth.model";

/**
 * Who is performing an operation, as the business layer sees them: an id and
 * a role, nothing else. Controllers build it from the authenticated request, so
 * services never touch `req.user` and can be called the same way from a test.
 */
export interface Actor {
    id: string;
    role: UserRole | "system";
}

/**
 * The platform acting on its own - a scheduled job cancelling an order no
 * restaurant accepted, say. A fixed, recognisable id so audit rows and
 * timelines show that no person did it.
 */
export const SYSTEM_ACTOR: Actor = { id: "000000000000000000000000", role: "system" };

/** The actor behind a request, from what the authentication middleware loaded. */
export const actorOf = (user: { _id: unknown; role: UserRole }): Actor => ({
    id: String(user._id),
    role: user.role,
});
