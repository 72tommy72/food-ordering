import { isOpenAt, localClock, normaliseHours } from "../../src/modules/Restaurant/opening-hours";

/**
 * Opening hours are pure functions of (windows, instant, time zone). Cairo is
 * UTC+2 in winter and UTC+3 in summer (DST since 2023), so fixed January
 * instants keep these tests independent of the day they run.
 *
 * 2026-01-09 is a Friday (day 5).
 */
const CAIRO = "Africa/Cairo";
const cairo = (local: string) => new Date(`${local}+02:00`);

describe("localClock", () => {
    it("reads the weekday and minute in the platform zone, not the server's", () => {
        // 23:30 UTC Thursday is already 01:30 Friday in Cairo.
        expect(localClock(new Date("2026-01-08T23:30:00Z"), CAIRO)).toEqual({ day: 5, minute: 90 });
        expect(localClock(new Date("2026-01-08T23:30:00Z"), "UTC")).toEqual({ day: 4, minute: 23 * 60 + 30 });
    });
});

describe("isOpenAt", () => {
    const lunch = [{ day: 5, open: "12:00", close: "16:00" }];

    it("treats no windows as always open", () => {
        expect(isOpenAt([], cairo("2026-01-09T03:00:00"), CAIRO)).toBe(true);
    });

    it("is open from `open` inclusive to `close` exclusive", () => {
        expect(isOpenAt(lunch, cairo("2026-01-09T11:59:00"), CAIRO)).toBe(false);
        expect(isOpenAt(lunch, cairo("2026-01-09T12:00:00"), CAIRO)).toBe(true);
        expect(isOpenAt(lunch, cairo("2026-01-09T15:59:00"), CAIRO)).toBe(true);
        expect(isOpenAt(lunch, cairo("2026-01-09T16:00:00"), CAIRO)).toBe(false);
    });

    it("applies a window to its own weekday only", () => {
        expect(isOpenAt(lunch, cairo("2026-01-10T13:00:00"), CAIRO)).toBe(false); // Saturday
    });

    it("runs an overnight window into the next morning", () => {
        const late = [{ day: 5, open: "18:00", close: "02:00" }];
        expect(isOpenAt(late, cairo("2026-01-09T17:59:00"), CAIRO)).toBe(false);
        expect(isOpenAt(late, cairo("2026-01-09T23:00:00"), CAIRO)).toBe(true);
        expect(isOpenAt(late, cairo("2026-01-10T01:59:00"), CAIRO)).toBe(true); // Saturday morning
        expect(isOpenAt(late, cairo("2026-01-10T02:00:00"), CAIRO)).toBe(false);
        // Friday's early morning belongs to THURSDAY's window, which does not exist.
        expect(isOpenAt(late, cairo("2026-01-09T01:00:00"), CAIRO)).toBe(false);
    });

    it("wraps Saturday's overnight window into Sunday", () => {
        const saturday = [{ day: 6, open: "20:00", close: "03:00" }];
        expect(isOpenAt(saturday, cairo("2026-01-11T02:30:00"), CAIRO)).toBe(true); // Sunday 02:30
    });

    it("supports split shifts on one day", () => {
        const split = [
            { day: 5, open: "08:00", close: "11:00" },
            { day: 5, open: "17:00", close: "23:00" },
        ];
        expect(isOpenAt(split, cairo("2026-01-09T09:00:00"), CAIRO)).toBe(true);
        expect(isOpenAt(split, cairo("2026-01-09T14:00:00"), CAIRO)).toBe(false);
        expect(isOpenAt(split, cairo("2026-01-09T18:00:00"), CAIRO)).toBe(true);
    });

    it("reads the same instant differently in another zone", () => {
        // 13:00 Cairo = 11:00 UTC: inside lunch in Cairo, outside it in UTC.
        const at = cairo("2026-01-09T13:00:00");
        expect(isOpenAt([{ day: 5, open: "12:00", close: "16:00" }], at, CAIRO)).toBe(true);
        expect(isOpenAt([{ day: 5, open: "12:00", close: "16:00" }], at, "UTC")).toBe(false);
    });
});

describe("normaliseHours", () => {
    it("sorts by day then opening time and drops unknown keys", () => {
        const input = [
            { day: 3, open: "18:00", close: "22:00" },
            { day: 1, open: "09:00", close: "12:00", extra: "x" } as { day: number; open: string; close: string },
            { day: 3, open: "08:00", close: "11:00" },
        ];
        expect(normaliseHours(input)).toEqual([
            { day: 1, open: "09:00", close: "12:00" },
            { day: 3, open: "08:00", close: "11:00" },
            { day: 3, open: "18:00", close: "22:00" },
        ]);
    });
});
