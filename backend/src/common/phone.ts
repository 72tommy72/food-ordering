/** "+20 100-000 0000" -> "+201000000000"; a leading 00 is read as +. */
export function normalizePhone(raw: string): string {
    const compact = raw.replace(/[\s().-]/g, "");
    return compact.startsWith("00") ? `+${compact.slice(2)}` : compact;
}

/** International form: + and 8 to 15 digits, the first not 0. */
export const INTERNATIONAL_PHONE = /^\+[1-9]\d{7,14}$/;
