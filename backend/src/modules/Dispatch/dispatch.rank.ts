import { distanceKm, LatLng } from "../../common/geo";

/**
 * Which driver gets a delivery - pure, so the rule is pinned by unit tests.
 *
 *  - only drivers with room: fewer than `maxLoad` deliveries in hand;
 *  - never one who already declined this order;
 *  - with the branch on the map: only drivers within `radiusKm` of it,
 *    nearest first, then the lighter load;
 *  - without it: the lightest load first, then the freshest position.
 */

export interface Candidate {
    driverId: string;
    name: string;
    location: LatLng & { at: Date };
    load: number;
}

export interface RankRules {
    maxLoad: number;
    radiusKm: number;
    exclude: string[];
}

export interface Ranked extends Candidate {
    distanceKm: number | null;
}

export function rankDrivers(candidates: Candidate[], branch: LatLng | null, rules: RankRules): Ranked[] {
    const excluded = new Set(rules.exclude);
    const eligible = candidates
        .filter((c) => c.load < rules.maxLoad && !excluded.has(c.driverId))
        .map((c) => ({ ...c, distanceKm: branch ? Math.round(distanceKm(branch, c.location) * 100) / 100 : null }));

    if (branch) {
        return eligible
            .filter((c) => (c.distanceKm as number) <= rules.radiusKm)
            .sort((a, b) => (a.distanceKm as number) - (b.distanceKm as number) || a.load - b.load || a.driverId.localeCompare(b.driverId));
    }
    return eligible.sort((a, b) => a.load - b.load || b.location.at.getTime() - a.location.at.getTime() || a.driverId.localeCompare(b.driverId));
}
