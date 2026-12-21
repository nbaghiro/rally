import { addDays, DAY_MS, weekday } from "./calendar.ts";
import { DIVISIONS, type Division } from "./divisions.ts";
import type { Earned } from "./xp.ts";

/**
 * Weekly league tiers, lowest first. They have their own names so they never read as the rating
 * divisions, which keep the metals.
 */
export const TIERS = ["club", "county", "regional", "national", "masters", "champions"] as const;

export type Tier = (typeof TIERS)[number];

export const TIER_NAMES: Readonly<Record<Tier, string>> = {
    club: "Club",
    county: "County",
    regional: "Regional",
    national: "National",
    masters: "Masters",
    champions: "Champions",
};

export const GROUP_SIZE = 30;
export const PROMOTED = 7;
export const RELEGATED = 5;
export const BADGES = 3;
export const BANDS = 9;

const HOUR_MS = 3_600_000;
const BAND_HOURS = 3;
const WEEK_ENDS_MS = 6 * DAY_MS + 21 * HOUR_MS;

export function tierName(tier: number): string {
    return TIER_NAMES[TIERS[clampTier(tier)] ?? "club"];
}

function clampTier(tier: number): number {
    return Math.min(TIERS.length - 1, Math.max(0, Math.round(tier)));
}

/** The timezone band for a UTC offset. Each band spans 3 hours, from UTC−12 to UTC+14. */
export function bandFor(offsetMs: number): number {
    const hours = offsetMs / HOUR_MS;
    return Math.min(BANDS - 1, Math.max(0, Math.floor((hours + 12) / BAND_HOURS)));
}

/** The band's reference offset from UTC, a fixed offset so the week never moves with DST. */
export function bandOffset(band: number): number {
    return (-11 + BAND_HOURS * band) * HOUR_MS;
}

function referenceDate(at: number, band: number): string {
    return new Date(at + bandOffset(band)).toISOString().slice(0, 10);
}

/** The Monday of the league week an instant falls in, for a band. */
export function weekOf(at: number, band: number): string {
    const date = referenceDate(at, band);
    return addDays(date, -weekday(date));
}

/** Monday 00:00 in the band's reference time. */
export function weekStarts(week: string, band: number): number {
    return Date.parse(`${week}T00:00:00Z`) - bandOffset(band);
}

/** Sunday 21:00 in the band's reference time, when the week settles. */
export function weekEnds(week: string, band: number): number {
    return weekStarts(week, band) + WEEK_ENDS_MS;
}

/** Whether XP earned at this instant counts for that week's league. */
export function inLeagueWeek(at: number, week: string, band: number): boolean {
    return at >= weekStarts(week, band) && at < weekEnds(week, band);
}

/** The group a player joins on their first XP of the week: the oldest open one, or a new one. */
export function pickGroup<G extends { id: string; size: number }>(groups: readonly G[]): G | null {
    return groups.find((group) => group.size < GROUP_SIZE) ?? null;
}

/** The tier a new player starts in: their Sprint division once placed, the bottom tier before. */
export function firstTier(sprintDivision: Division | null): number {
    return sprintDivision === null ? 0 : clampTier(DIVISIONS.indexOf(sprintDivision));
}

/** The tier for a player's next group: the last group's tier plus its move. */
export function nextTier(
    last: { tier: number; move: number | null } | null,
    sprintDivision: Division | null,
): number {
    if (last === null) {
        return firstTier(sprintDivision);
    }
    return clampTier(last.tier + (last.move ?? 0));
}

export interface Standing {
    playerId: string;
    points: number;
    /** When the player reached their points, which breaks ties. */
    reachedAt: number;
}

/** A player's points for the week: the XP earned inside it, and when they last rose. */
export function standing(
    playerId: string,
    xp: readonly Earned[],
    week: string,
    band: number,
): Standing {
    let points = 0;
    let reachedAt = weekStarts(week, band);
    for (const { activity, xp: amount } of xp) {
        if (amount > 0 && inLeagueWeek(activity.at, week, band)) {
            points += amount;
            reachedAt = Math.max(reachedAt, activity.at);
        }
    }
    return { playerId, points, reachedAt };
}

export interface Row extends Standing {
    place: number;
    /** +1 promotion, 0 stays, −1 relegation, as written to `members.move`. */
    move: number;
    badge: boolean;
}

/**
 * The group's table: most points first, ties to whoever got there first. The top 7 go up and the
 * bottom 5 down, except from the top and bottom tiers; the top tier's top 3 get the weekly
 * badge. In a group too small for both, promotion wins.
 */
export function table(standings: readonly Standing[], tier: number): Row[] {
    const top = clampTier(tier) === TIERS.length - 1;
    const bottom = clampTier(tier) === 0;
    const sorted = [...standings].sort(
        (a, b) =>
            b.points - a.points ||
            a.reachedAt - b.reachedAt ||
            (a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0),
    );
    const relegateFrom = Math.max(PROMOTED, sorted.length - RELEGATED) + 1;
    return sorted.map((entry, index) => {
        const place = index + 1;
        let move = 0;
        if (!top && place <= PROMOTED) {
            move = 1;
        } else if (!bottom && place >= relegateFrom) {
            move = -1;
        }
        return { ...entry, place, move, badge: top && place <= BADGES };
    });
}

/**
 * Points between a player and the promotion line: positive is the lead over the first place
 * below the line, negative is how far they are from the last place above it. Null in the top
 * tier, for a player not in the table, or while the group is too small to have anyone below it.
 */
export function promotionGap(rows: readonly Row[], playerId: string, tier: number): number | null {
    if (clampTier(tier) === TIERS.length - 1) {
        return null;
    }
    const me = rows.find((row) => row.playerId === playerId);
    if (me === undefined) {
        return null;
    }
    if (me.place <= PROMOTED) {
        const below = rows[PROMOTED];
        return below === undefined ? null : me.points - below.points;
    }
    const line = rows[PROMOTED - 1];
    return line === undefined ? 0 : me.points - line.points;
}
