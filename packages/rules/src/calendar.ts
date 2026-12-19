/** Local dates as `YYYY-MM-DD`, and the instants where they start in a timezone. */

export const DAY_MS = 86_400_000;

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
    let found = formatters.get(timeZone);
    if (found === undefined) {
        found = new Intl.DateTimeFormat("en-CA", {
            timeZone,
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hourCycle: "h23",
        });
        formatters.set(timeZone, found);
    }
    return found;
}

function parts(at: number, timeZone: string): Record<string, number> {
    const out: Record<string, number> = {};
    for (const part of formatter(timeZone).formatToParts(at)) {
        if (part.type !== "literal") {
            out[part.type] = Number(part.value);
        }
    }
    return out;
}

/** The local date at an instant in a timezone. */
export function localDate(at: number, timeZone: string): string {
    const p = parts(at, timeZone);
    return [p.year, p.month, p.day].map((n, i) => String(n).padStart(i ? 2 : 4, "0")).join("-");
}

/** The timezone's offset from UTC at an instant, in milliseconds. */
export function zoneOffset(at: number, timeZone: string): number {
    const p = parts(at, timeZone);
    const local = Date.UTC(
        p.year ?? 1970,
        (p.month ?? 1) - 1,
        p.day ?? 1,
        p.hour ?? 0,
        p.minute ?? 0,
        p.second ?? 0,
    );
    return local - Math.floor(at / 1000) * 1000;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Midnight UTC of a `YYYY-MM-DD` date. Throws on anything that isn't a real calendar date. */
export function utcOf(date: string): number {
    const match = DATE.exec(date);
    const at = match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : NaN;
    if (Number.isNaN(at) || utcDate(at) !== date) throw new Error(`Not a calendar date: ${date}`);
    return at;
}

/** The UTC date at an instant. */
export function utcDate(at: number): string {
    return new Date(at).toISOString().slice(0, 10);
}

/** The date `days` after a date. */
export function addDays(date: string, days: number): string {
    return utcDate(utcOf(date) + days * DAY_MS);
}

/** Whole days from one date to another. */
export function daysBetween(from: string, to: string): number {
    return Math.round((utcOf(to) - utcOf(from)) / DAY_MS);
}

/** Monday 0 to Sunday 6. */
export function weekday(date: string): number {
    return (new Date(utcOf(date)).getUTCDay() + 6) % 7;
}

/** The instant a local wall-clock time occurs in a timezone (`ms` after the date's midnight). */
export function zonedInstant(date: string, timeZone: string, ms = 0): number {
    const wall = utcOf(date) + ms;
    let at = wall - zoneOffset(wall, timeZone);
    at = wall - zoneOffset(at, timeZone);
    return at;
}

/** The instant a local date starts in a timezone. */
export function startOfDate(date: string, timeZone: string): number {
    return zonedInstant(date, timeZone);
}
