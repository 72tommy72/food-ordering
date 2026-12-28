import { restaurantRepository } from "./restaurant.repository";
import { authRepository } from "../Auth/auth.repository";
import { teamRepository } from "../Team/team.repository";

/**
 * The account that runs a branch's restaurant - but only while it still holds
 * the vendor role. A vendor moved to another role keeps `ownerId` on the
 * restaurant until an administrator reassigns it, and must stop hearing about
 * its orders (notifications, live order updates, driver positions) the moment
 * the role changes, exactly as HTTP stops serving it.
 *
 * For news about money (a complaint charged to the restaurant) - the owner alone.
 */
export async function vendorOwnerOfBranch(branchId: string): Promise<string | null> {
    const ownerId = await restaurantRepository.findOwnerIdOfBranch(branchId);
    if (!ownerId) return null;
    const owner = await authRepository.findById(ownerId);
    return owner?.role === "vendor" ? String(ownerId) : null;
}

/**
 * Everyone who runs a branch's restaurant day to day: the owner and its
 * staff, each only while they still hold the vendor role. Who hears about the
 * restaurant's orders, complaints and drivers.
 */
export async function restaurantTeamOfBranch(branchId: string): Promise<string[]> {
    const pair = await restaurantRepository.findBranchWithRestaurant(branchId);
    if (!pair) return [];
    const ids = [...new Set([...(pair.restaurant.ownerId ? [String(pair.restaurant.ownerId)] : []), ...(await teamRepository.memberIdsOf(String(pair.restaurant._id)))])];
    if (ids.length === 0) return [];
    const people = await authRepository.findManyByIds(ids);
    return people.filter((p) => p.role === "vendor").map((p) => String(p._id));
}
