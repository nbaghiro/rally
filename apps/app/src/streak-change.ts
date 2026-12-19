import type { StreakView } from "@rally/contract/profile";

/**
 * What happened to the streak since this device last saw it, for the freeze_used and streak_lost
 * events. Streaks are worked out on the server; the device keeps only the length it last saw and
 * the freeze dates it has already reported.
 */

export type StreakSeen = { current: number; used: string[] };

export type StreakChange = { lost: number | null; used: string[]; seen: StreakSeen };

export function streakChange(
    seen: StreakSeen | null,
    streak: Pick<StreakView, "current" | "used">,
): StreakChange {
    const used = seen
        ? streak.used.filter((day) => !seen.used.includes(day))
        : // The first look on a device reports only the latest freeze, not a month of them.
          [...streak.used].sort().slice(-1);
    const lost = seen && streak.current < seen.current ? seen.current : null;
    return { lost, used, seen: { current: streak.current, used: [...streak.used] } };
}
