/**
 * The age gate (product.md 5.2). Only the birth year and month are asked, so a player's age is
 * counted in whole months from the end of the birth month: someone born in December 2013 is
 * treated as 13 from January 2027. That never lets a 12-year-old through; at most it keeps a
 * player waiting a month past their birthday.
 */

export const MIN_AGE = 13;
export const ADULT_AGE = 18;
/** Teens may change who can challenge and find them from this age. */
export const TEEN_PRIVACY_AGE = 16;
const OLDEST = 120;

export type AgeBand = "under13" | "teen" | "adult";

/** `YYYY-MM` or `YYYY-MM-DD` to a month count. */
function months(date: string): number {
    const match = /^(\d{4})-(\d{2})/.exec(date);
    if (!match) throw new Error(`Expected a year and month, got ${date}`);
    return Number(match[1]) * 12 + Number(match[2]) - 1;
}

/** Whole years of age on `today`, counting from the end of the birth month. */
export function ageOn(born: string, today: string): number {
    const full = months(today) - months(born) - 1;
    return Math.floor(full / 12);
}

/** Whether a birth month is plausible: not in the future and not more than 120 years ago. */
export function bornValid(born: string, today: string): boolean {
    const month = Number(born.slice(5, 7));
    if (month < 1 || month > 12) return false;
    const diff = months(today) - months(born);
    return diff >= 0 && diff <= OLDEST * 12;
}

export function ageBand(born: string, today: string): AgeBand {
    const age = ageOn(born, today);
    if (age < MIN_AGE) return "under13";
    return age < ADULT_AGE ? "teen" : "adult";
}

/** Whether a teen may change the challenge and search settings that start restricted. */
export function teenPrivacyOpen(born: string, today: string): boolean {
    return ageOn(born, today) >= TEEN_PRIVACY_AGE;
}

/** The first day of the birth month, which is what `players.born` stores. */
export function bornDate(born: string): string {
    return `${born.slice(0, 7)}-01`;
}
