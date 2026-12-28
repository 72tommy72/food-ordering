import Joi from "joi";

/**
 * Arabic alongside English.
 *
 * Content (restaurant, branch, product, option, category and zone names and
 * descriptions) carries an optional Arabic twin - `nameAr`, `descriptionAr` -
 * that every response includes (null when not written yet), so an app shows
 * whichever its user reads and falls back to English. Messages the platform
 * writes itself (notifications and pushes) are written in the recipient's
 * language (`language` on the account).
 */

export const LANGUAGES = ["en", "ar"] as const;
export type Language = (typeof LANGUAGES)[number];

/**
 * An optional Arabic text field. `""` or `null` on an update clears it, so the
 * service turns both into "unset".
 */
export const arabicText = (max: number) => Joi.string().trim().max(max).allow("", null);

/** What a service writes for an Arabic field it was sent: the text, or null to clear it. */
export const arabicValue = (value: string | null | undefined): string | null => (value === undefined || value === null || value.trim() === "" ? null : value.trim());

/** What a mapper publishes: the Arabic text, or null. */
export const ar = (value: string | null | undefined): string | null => (value ? value : null);

/* ------------------------------------------------------------- matching */

/** Harakat, superscript alef and tatweel - never part of how a word is spelled for searching. */
const MARKS = /[ً-ٰٟـ]/g;
const ARABIC_LETTER = /[ء-ي]/;

/** The letters people type interchangeably, folded to one spelling. */
const FOLD: Record<string, string> = { "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ى": "ي", "ة": "ه", "ؤ": "و", "ئ": "ي" };

/** Each folded letter as every spelling it may be stored under. */
const VARIANTS: Record<string, string> = { "ا": "[اأإآٱ]", "ي": "[يىئ]", "ه": "[هة]", "و": "[وؤ]" };

export const hasArabic = (text: string): boolean => ARABIC_LETTER.test(text);

/** Strips marks and folds letter variants: "الْبِيتزا" and "البيتزة" both become "البيتزا"/"البيتزه". */
export const foldArabic = (text: string): string => text.replace(MARKS, "").replace(/[أإآٱىةؤئ]/g, (c) => FOLD[c] ?? c);

/**
 * A regular-expression SOURCE matching an Arabic term however it was stored:
 * any alef, yeh or teh-marbuta spelling, with or without harakat or tatweel
 * between the letters. Every character outside the fixed classes is escaped by
 * the caller's escaper, so nothing user-typed becomes syntax.
 */
export function arabicPatternSource(term: string, escape: (s: string) => string): string {
    const folded = foldArabic(term);
    // Nothing but marks: match them literally rather than build an empty pattern that matches everything.
    if (folded.trim() === "") return escape(term);
    const between = "[\\u064B-\\u065F\\u0670\\u0640]*";
    return [...folded].map((c) => VARIANTS[c] ?? escape(c)).join(between);
}
