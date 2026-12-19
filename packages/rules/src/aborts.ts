/**
 * Aborts: two in 24 hours cost nothing, the third and later count as a loss and hold the player
 * out of the queue for 5 minutes after each one. The facts are the player's matches with
 * `ending = abort`.
 */

export const ABORT_PERIOD_MS = 24 * 60 * 60 * 1000;
export const FREE_ABORTS = 2;
export const ABORT_COOLDOWN_MS = 5 * 60 * 1000;

/** Aborts in the 24 hours up to `now`, from the times of the player's aborted matches. */
export function abortCount(times: readonly number[], now: number): number {
    return times.filter((at) => at <= now && now - at < ABORT_PERIOD_MS).length;
}

/** Whether an abort at `now` counts as a loss, given the aborts already recorded. */
export function abortIsLoss(times: readonly number[], now: number): boolean {
    return abortCount(times, now) >= FREE_ABORTS;
}

/** When the player may search again, or null when there is no cooldown. */
export function queueCooldownEnds(times: readonly number[], now: number): number | null {
    if (abortCount(times, now) <= FREE_ABORTS) {
        return null;
    }
    const latest = Math.max(...times.filter((at) => at <= now));
    const ends = latest + ABORT_COOLDOWN_MS;
    return ends > now ? ends : null;
}
