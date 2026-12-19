import { PAIR_LIMIT, PAIR_PERIOD_MS } from "./matchmaking.ts";

/** One XP-earning fact, with the local date it happened on for the daily caps. */
export type Activity =
    | {
          kind: "rated";
          at: number;
          day: string;
          win: boolean;
          /** Null for a ghost duel. */
          opponentId: string | null;
      }
    | { kind: "unrated"; at: number; day: string }
    | { kind: "daily"; at: number; day: string; solved: boolean }
    | { kind: "five"; at: number; day: string; correct: number }
    | { kind: "drill"; at: number; day: string };

export const XP = {
    rated: 10,
    win: 10,
    unrated: 5,
    unratedDailyCap: 50,
    dailySolved: 20,
    dailyAttempted: 10,
    fiveCorrect: 1,
    drill: 5,
    drillDailyCap: 30,
} as const;

export interface Earned {
    activity: Activity;
    xp: number;
}

/**
 * XP for each activity, in time order. Ghost duels earn half; rated duels past the pair limit
 * earn nothing; unrated duels and rooms stop at 50 a day and drills (pace lines included) at 30.
 */
export function earned(activities: readonly Activity[]): Earned[] {
    const sorted = [...activities].sort((a, b) => a.at - b.at);
    const capped = new Map<string, number>();
    const pairTimes = new Map<string, number[]>();
    const capFor = (key: string, amount: number, cap: number): number => {
        const used = capped.get(key) ?? 0;
        const given = Math.max(0, Math.min(amount, cap - used));
        capped.set(key, used + given);
        return given;
    };
    return sorted.map((activity) => {
        switch (activity.kind) {
            case "rated": {
                const base = XP.rated + (activity.win ? XP.win : 0);
                if (activity.opponentId === null) {
                    return { activity, xp: base / 2 };
                }
                const times = pairTimes.get(activity.opponentId) ?? [];
                const recent = times.filter((at) => activity.at - at < PAIR_PERIOD_MS).length;
                times.push(activity.at);
                pairTimes.set(activity.opponentId, times);
                return { activity, xp: recent >= PAIR_LIMIT ? 0 : base };
            }
            case "unrated":
                return {
                    activity,
                    xp: capFor(`unrated:${activity.day}`, XP.unrated, XP.unratedDailyCap),
                };
            case "daily":
                return { activity, xp: activity.solved ? XP.dailySolved : XP.dailyAttempted };
            case "five":
                return { activity, xp: Math.max(0, activity.correct) * XP.fiveCorrect };
            case "drill":
                return {
                    activity,
                    xp: capFor(`drill:${activity.day}`, XP.drill, XP.drillDailyCap),
                };
        }
    });
}

/** Total XP, optionally only for activities in `[from, to)`. */
export function totalXp(activities: readonly Activity[], from = -Infinity, to = Infinity): number {
    return earned(activities)
        .filter(({ activity }) => activity.at >= from && activity.at < to)
        .reduce((sum, { xp }) => sum + xp, 0);
}

export interface Level {
    level: number;
    /** XP earned since reaching this level. */
    into: number;
    /** XP this level takes to clear. */
    span: number;
}

/** Level 2 takes 100 XP and each level after takes 50 more than the one before. */
export function level(xp: number): Level {
    let current = 1;
    let span = 100;
    let remaining = Math.max(0, xp);
    while (remaining >= span) {
        remaining -= span;
        current += 1;
        span += 50;
    }
    return { level: current, into: remaining, span };
}

/** Lifetime XP needed to reach a level. */
export function xpForLevel(target: number): number {
    let total = 0;
    for (let l = 1; l < target; l += 1) {
        total += 100 + 50 * (l - 1);
    }
    return total;
}
