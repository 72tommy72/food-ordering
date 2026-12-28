import { rankDrivers, Candidate } from "../../src/modules/Dispatch/dispatch.rank";
import { distanceKm } from "../../src/common/geo";

/** Who gets a delivery, on hand-made positions around a Zamalek branch. */

const branch = { lat: 30.0609, lng: 31.2194 };
const now = new Date("2026-03-01T12:00:00Z");
const driver = (id: string, lat: number, lng: number, load = 0, secondsAgo = 10): Candidate => ({
    driverId: id,
    name: id,
    location: { lat, lng, at: new Date(now.getTime() - secondsAgo * 1000) },
    load,
});

describe("distanceKm", () => {
    it("is zero for the same point and about 111 km per degree of latitude", () => {
        expect(distanceKm(branch, branch)).toBe(0);
        expect(Math.round(distanceKm({ lat: 30, lng: 31 }, { lat: 31, lng: 31 }))).toBe(111);
    });
});

describe("rankDrivers", () => {
    const rules = { maxLoad: 2, radiusKm: 10, exclude: [] as string[] };

    it("nearest first within the radius, then the lighter load", () => {
        const ranked = rankDrivers([driver("far", 30.12, 31.25), driver("near", 30.062, 31.22, 1), driver("nearFree", 30.062, 31.22, 0), driver("outside", 30.5, 31.5)], branch, rules);
        expect(ranked.map((r) => r.driverId)).toEqual(["nearFree", "near", "far"]);
        expect(ranked[0].distanceKm).toBeLessThan(0.5);
    });

    it("skips full drivers and anyone who declined this order", () => {
        const ranked = rankDrivers([driver("full", 30.061, 31.219, 2), driver("declined", 30.061, 31.219), driver("ok", 30.07, 31.23)], branch, { ...rules, exclude: ["declined"] });
        expect(ranked.map((r) => r.driverId)).toEqual(["ok"]);
    });

    it("without the branch on the map: lightest load, then the freshest position", () => {
        const ranked = rankDrivers([driver("busy", 30, 31, 1, 5), driver("stale", 30, 31, 0, 200), driver("fresh", 30, 31, 0, 5)], null, rules);
        expect(ranked.map((r) => r.driverId)).toEqual(["fresh", "stale", "busy"]);
        expect(ranked[0].distanceKm).toBeNull();
    });

    it("nobody eligible is an empty list", () => {
        expect(rankDrivers([driver("x", 31, 32)], branch, rules)).toEqual([]);
    });
});
