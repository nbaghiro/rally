/**
 * The latency rule for races (product.md 2.3): the server's receive time decides, unless two
 * finishes arrive within 250 ms of each other. Then client-reported times decide, each accepted
 * only if it is no earlier than the server receive time minus the round trip and 50 ms.
 */

export const CLOSE_FINISH_MS = 250;
export const CLIENT_SLACK_MS = 50;

export type Finish = {
    /** Server receive time, in ms since the match or round started on the server clock. */
    serverMs: number;
    /** The client's reported time on the same timeline, through its synced clock. */
    clientMs: number;
    /** The latest measured round trip for that player. */
    rttMs: number;
};

/** The time the rule uses for a finish when it is compared with a close one. */
export function trustedMs(finish: Finish): number {
    const earliest = finish.serverMs - finish.rttMs - CLIENT_SLACK_MS;
    return finish.clientMs >= earliest ? finish.clientMs : finish.serverMs;
}

/** Negative if `a` finished first, positive if `b` did, zero for a true tie. */
export function compareFinishes(a: Finish, b: Finish): number {
    if (Math.abs(a.serverMs - b.serverMs) > CLOSE_FINISH_MS) return a.serverMs - b.serverMs;
    return trustedMs(a) - trustedMs(b);
}

/**
 * Orders several finishes. Close finishes are compared on trusted times; the rest on server
 * times. Returns the indexes of `finishes`, first finisher first.
 */
export function orderFinishes(finishes: readonly Finish[]): number[] {
    return finishes
        .map((_, i) => i)
        .sort((i, j) => {
            const byRule = compareFinishes(finishes[i] as Finish, finishes[j] as Finish);
            return byRule !== 0 ? byRule : i - j;
        });
}
