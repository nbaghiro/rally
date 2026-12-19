import { addDays, DAY_MS, daysBetween, startOfDate } from "./calendar.ts";

/** A local date with qualifying play, and the timezone it was played in when known. */
export interface StreakDay {
    day: string;
    zone?: string;
}

export interface Outage {
    startsAt: number;
    endsAt: number;
}

export interface StreakInput {
    days: readonly StreakDay[];
    outages: readonly Outage[];
    /** The player's local date now. */
    today: string;
    /** The player's current timezone. */
    zone: string;
}

export interface Streak {
    current: number;
    longest: number;
    /** Freezes held now, at most 3. */
    held: number;
    /** Freezes earned over the player's history. */
    earned: number;
    playedToday: boolean;
    /** Days a freeze was used on. */
    frozen: string[];
    /** Days an outage of over an hour protected. */
    protected: string[];
    /** Dates skipped only because the player moved timezone. */
    travel: string[];
}

export const MAX_FREEZES = 3;
export const OUTAGE_MIN_MS = 60 * 60 * 1000;

/** Freezes come at streak lengths 7, 14 and 30, then every 30 days after. */
export function earnsFreeze(length: number): boolean {
    return length === 7 || length === 14 || (length >= 30 && length % 30 === 0);
}

function outageCovers(outages: readonly Outage[], day: string, zone: string): boolean {
    const start = startOfDate(day, zone);
    const end = startOfDate(addDays(day, 1), zone);
    let covered = 0;
    for (const outage of outages) {
        covered += Math.max(0, Math.min(end, outage.endsAt) - Math.max(start, outage.startsAt));
    }
    return covered > OUTAGE_MIN_MS;
}

/**
 * How many of the dates strictly between two played dates were really lived through. A move
 * east can skip a calendar date in a few hours; only the real time between the end of the first
 * date and the start of the second counts as missed days.
 */
function realGap(from: StreakDay, to: StreakDay, zone: string): number {
    const dates = daysBetween(from.day, to.day) - 1;
    if (dates <= 0) {
        return 0;
    }
    const ends = startOfDate(addDays(from.day, 1), from.zone ?? zone);
    const starts = startOfDate(to.day, to.zone ?? zone);
    return Math.min(dates, Math.max(0, Math.round((starts - ends) / DAY_MS)));
}

/**
 * The streak from the dates with qualifying play and the outages. A missed date uses a freeze
 * when one is held and ends the streak otherwise; today never counts as missed.
 */
export function streak(input: StreakInput): Streak {
    const byDay = new Map<string, StreakDay>();
    for (const day of input.days) {
        if (day.day <= input.today && !byDay.has(day.day)) {
            byDay.set(day.day, day);
        }
    }
    const played = [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
    const result: Streak = {
        current: 0,
        longest: 0,
        held: 0,
        earned: 0,
        playedToday: byDay.has(input.today),
        frozen: [],
        protected: [],
        travel: [],
    };

    const gap = (from: StreakDay, to: StreakDay): void => {
        const dates = daysBetween(from.day, to.day) - 1;
        if (dates <= 0 || result.current === 0) {
            return;
        }
        const skipped = dates - realGap(from, to, input.zone);
        for (let i = 1; i <= dates; i += 1) {
            const day = addDays(from.day, i);
            if (i <= skipped) {
                result.travel.push(day);
            } else if (outageCovers(input.outages, day, from.zone ?? input.zone)) {
                result.protected.push(day);
            } else if (result.held > 0) {
                result.held -= 1;
                result.frozen.push(day);
            } else {
                result.current = 0;
                return;
            }
        }
    };

    let previous: StreakDay | null = null;
    for (const day of played) {
        if (previous !== null) {
            gap(previous, day);
        }
        result.current += 1;
        if (earnsFreeze(result.current)) {
            result.earned += 1;
            result.held = Math.min(MAX_FREEZES, result.held + 1);
        }
        result.longest = Math.max(result.longest, result.current);
        previous = day;
    }
    if (previous !== null && !result.playedToday) {
        gap(previous, { day: input.today, zone: input.zone });
    }
    return result;
}
