import { OpeningHoursEntry } from "./restaurant.types";

/**
 * Whether a branch is inside an opening window at a given instant.
 *
 * Pure, so the rules are testable without a clock or a database:
 *
 *  - times are read in the PLATFORM time zone (settings.timezone), because a
 *    restaurant's "09:00" means 09:00 where the restaurant is, whatever the
 *    server's own clock says;
 *  - a window whose `close` is earlier than (or equal to) its `open` runs past
 *    midnight: "18:00-02:00" on Friday is open Friday 18:00-24:00 and Saturday
 *    00:00-02:00;
 *  - a branch with NO windows configured has not restricted its hours and is
 *    treated as always open - the alternative would silently hide every new
 *    branch until someone found the hours editor.
 */

const minutesOf = (hhmm: string): number => {
    const [h, m] = hhmm.split(":").map(Number);
    return h * 60 + m;
};

const DAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Weekday (0-6) and minute of day at `at`, in `timeZone`. */
export const localClock = (at: Date, timeZone: string): { day: number; minute: number } => {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
    }).formatToParts(at);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    return { day: DAY_INDEX[get("weekday")] ?? 0, minute: Number(get("hour")) * 60 + Number(get("minute")) };
};

export const isOpenAt = (hours: readonly OpeningHoursEntry[], at: Date, timeZone: string): boolean => {
    if (hours.length === 0) return true;
    const { day, minute } = localClock(at, timeZone);
    const yesterday = (day + 6) % 7;

    return hours.some((window) => {
        const open = minutesOf(window.open);
        const close = minutesOf(window.close);
        const overnight = close <= open;
        if (window.day === day) {
            return overnight ? minute >= open : minute >= open && minute < close;
        }
        // The after-midnight tail of yesterday's overnight window.
        return overnight && window.day === yesterday && minute < close;
    });
};

/** Sorted by day then opening time, so the stored order is the display order. */
export const normaliseHours = (hours: readonly OpeningHoursEntry[]): OpeningHoursEntry[] =>
    [...hours]
        .map((h) => ({ day: h.day, open: h.open, close: h.close }))
        .sort((a, b) => a.day - b.day || a.open.localeCompare(b.open));
