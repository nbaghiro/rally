// The numbers a lobby and a profile show, computed on read from the facts in Postgres with the
// rules package (plan.md "Where each derived value is computed"): ratings with the "?" rule and
// divisions, the overall rating, the streak, XP and level, and the league place. Nothing here is
// stored.
import type { Mode, Division as DivisionName } from "@rally/contract/primitives";
import type { ModeStats, Profile, StreakView } from "@rally/contract/profile";
import type { Driver } from "@rally/db/driver";
import { groupMembers, memberships } from "@rally/db/leagues";
import { activities, daysFor, outages, type ActivityFact } from "@rally/db/progress";
import { modeFacts, type ModeFacts } from "@rally/db/ratings";
import { addDays, localDate, utcDate } from "@rally/rules/calendar";
import { DIVISION_FLOORS, nextDivision, shownDivision } from "@rally/rules/divisions";
import { START, displayedDeviation } from "@rally/rules/glicko";
import {
    bandOffset,
    standing,
    table,
    weekEnds,
    weekOf,
    weekStarts,
    type Row,
} from "@rally/rules/leagues";
import { MODES } from "@rally/rules/modes";
import { isProvisional, overallRating, type Overall } from "@rally/rules/ratings";
import { streak } from "@rally/rules/streaks";
import { earned, level, type Activity } from "@rally/rules/xp";

import { iso } from "./clock.ts";

const STREAK_DAYS = 30;

function nextOf(rating: number, division: DivisionName): ModeStats["nextDivision"] {
    const next = nextDivision(rating, division);
    if (!next) return null;
    const floor = DIVISION_FLOORS[division];
    const top = DIVISION_FLOORS[next.division];
    const progress = Number.isFinite(floor)
        ? Math.min(1, Math.max(0, (rating - floor) / (top - floor)))
        : Math.min(1, Math.max(0, 1 - next.needed / top));
    return { division: next.division, points: next.needed, progress };
}

/** One mode's card from its stored facts; a mode never played starts at the rules' start. */
export function modeStats(mode: Mode, facts: ModeFacts | undefined, at: number): ModeStats {
    if (!facts) {
        return {
            mode,
            rating: START.rating,
            deviation: START.deviation,
            provisional: true,
            games: 0,
            peak: null,
            division: null,
            nextDivision: null,
            lastChange: null,
        };
    }
    const deviation = displayedDeviation(facts, Date.parse(facts.playedAt), at);
    const provisional = isProvisional(facts.games, deviation);
    const division = shownDivision(facts.history, provisional);
    return {
        mode,
        rating: facts.rating,
        deviation,
        provisional,
        games: facts.games,
        peak: facts.peak,
        division,
        nextDivision: division ? nextOf(facts.rating, division) : null,
        lastChange: facts.lastChange,
    };
}

/** Every mode's card, in the order the modes are shown. */
export async function modesFor(db: Driver, playerId: string, at: number): Promise<ModeStats[]> {
    const facts = await modeFacts(db, playerId);
    return MODES.map((mode) =>
        modeStats(
            mode,
            facts.find((f) => f.mode === mode),
            at,
        ),
    );
}

export function overallOf(modes: readonly ModeStats[]): Overall | null {
    return overallRating(
        Object.fromEntries(
            modes.map((m) => [m.mode, { rating: m.rating, provisional: m.provisional }]),
        ),
    );
}

/** The streak with its last 30 local dates, from a player's days and the outages. */
export function streakView(
    days: readonly string[],
    down: readonly { startsAt: string; endsAt: string }[],
    timezone: string,
    at: number,
): StreakView {
    const today = localDate(at, timezone);
    const result = streak({
        days: days.map((day) => ({ day })),
        outages: down.map((o) => ({
            startsAt: Date.parse(o.startsAt),
            endsAt: Date.parse(o.endsAt),
        })),
        today,
        zone: timezone,
    });
    const played = new Set(days);
    const frozen = new Set([...result.frozen, ...result.protected, ...result.travel]);
    const calendar: StreakView["days"] = [];
    for (let i = STREAK_DAYS - 1; i >= 0; i--) {
        const day = addDays(today, -i);
        calendar.push(played.has(day) ? "played" : frozen.has(day) ? "frozen" : "missed");
    }
    return {
        current: result.current,
        longest: result.longest,
        freezes: result.held,
        playedToday: result.playedToday,
        days: calendar,
        used: result.frozen.filter((day) => day >= addDays(today, -(STREAK_DAYS - 1))),
    };
}

/** The streak with its last 30 local dates, in the player's timezone. */
export async function streakFor(
    db: Driver,
    playerId: string,
    timezone: string,
    at: number,
): Promise<StreakView> {
    const [days, down] = await Promise.all([daysFor(db, playerId), outages(db)]);
    return streakView(days, down, timezone, at);
}

/** A stored activity as the XP rules take it, dated by `dayOf`. */
export function activityOf(fact: ActivityFact, dayOf: (at: number) => string): Activity {
    const at = Date.parse(fact.at);
    const day = dayOf(at);
    switch (fact.kind) {
        case "rated":
            return {
                kind: "rated",
                at,
                day,
                win: fact.result === 1,
                // A deleted opponent keeps the pair limit apart from ghosts.
                opponentId: fact.ghost ? null : (fact.opponentId ?? `deleted:${fact.at}`),
            };
        case "unrated":
            return { kind: "unrated", at, day };
        case "daily":
            return { kind: "daily", at, day: fact.day, solved: fact.solved };
        case "five":
            return {
                kind: "five",
                at,
                day: fact.day,
                correct: fact.five.filter((ms) => ms !== null).length,
            };
        case "drill":
            return { kind: "drill", at, day };
    }
}

/** Lifetime XP and the level it makes. */
export async function levelFor(
    db: Driver,
    playerId: string,
    timezone: string,
): Promise<Profile["level"]> {
    const facts = await activities(db, [playerId], null, null);
    const xp = earned(facts.map((f) => activityOf(f, (at) => localDate(at, timezone)))).reduce(
        (sum, e) => sum + e.xp,
        0,
    );
    const reached = level(xp);
    return {
        level: reached.level,
        xp: Math.round(xp),
        into: Math.round(reached.into),
        needed: reached.span,
    };
}

export type LeagueGroup = { leagueId: string; week: string; tier: number; band: number };

/**
 * A group's table from its members' XP in the week (league points), with each member's username
 * and stored move. Activities from the day before count toward the 24-hour pair limit only.
 */
export async function tableOf(
    db: Driver,
    group: LeagueGroup,
): Promise<(Row & { username: string | null; stored: number | null })[]> {
    const members = await groupMembers(db, group.leagueId);
    if (members.length === 0) return [];
    const starts = weekStarts(group.week, group.band);
    const facts = await activities(
        db,
        members.map((m) => m.playerId),
        iso(starts - 86_400_000),
        iso(weekEnds(group.week, group.band)),
    );
    const offset = bandOffset(group.band);
    const rows = table(
        members.map((member) =>
            standing(
                member.playerId,
                earned(
                    facts
                        .filter((f) => f.playerId === member.playerId)
                        .map((f) => activityOf(f, (t) => utcDate(t + offset))),
                ),
                group.week,
                group.band,
            ),
        ),
        group.tier,
    );
    return rows.map((row) => {
        const member = members.find((m) => m.playerId === row.playerId);
        return { ...row, username: member?.username ?? null, stored: member?.move ?? null };
    });
}

/**
 * This week's league tier, place and group size, or null when the player isn't in this week's
 * group.
 */
export async function leagueSpot(
    db: Driver,
    playerId: string,
    at: number,
): Promise<{ tier: number; place: number; size: number } | null> {
    const [current] = await memberships(db, playerId, 1);
    if (!current || current.week !== weekOf(at, current.band)) return null;
    const rows = await tableOf(db, current);
    const mine = rows.find((r) => r.playerId === playerId);
    return mine ? { tier: current.tier, place: mine.place, size: rows.length } : null;
}
