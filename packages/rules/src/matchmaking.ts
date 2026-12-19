/**
 * The queue's pairing policy: the widening window, mutual windows, the exclusions, the ghost and
 * pace offers and the pace line itself. `Queue` holds tickets in memory and calls these.
 */

export const WINDOW_START = 40;
export const WINDOW_START_PROVISIONAL = 150;
export const WINDOW_CAP = 350;
export const GHOST_OFFER_SECONDS = 8;
export const PACE_OFFER_SECONDS = 30;
export const SEARCH_LIMIT_SECONDS = 90;
/** Rated games the same pair may play in 24 hours, rematches and friend duels included. */
export const PAIR_LIMIT = 3;
export const PAIR_PERIOD_MS = 24 * 60 * 60 * 1000;
export const GHOST_RANGE = 100;
export const GHOST_MAX_USES = 50;
export const GHOST_MIN_GAMES = 10;
export const GHOST_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

const FAST_RATE = 5;
const SLOW_RATE = 15;

/** The rating range around a player after searching for `seconds`. */
export function searchWindow(seconds: number, provisional: boolean): number {
    const t = Math.max(0, seconds);
    const start = provisional ? WINDOW_START_PROVISIONAL : WINDOW_START;
    const early = Math.min(t, GHOST_OFFER_SECONDS) * FAST_RATE;
    const late = Math.max(0, t - GHOST_OFFER_SECONDS) * SLOW_RATE;
    return Math.min(WINDOW_CAP, start + early + late);
}

export interface Ticket {
    playerId: string;
    rating: number;
    provisional: boolean;
    /** Milliseconds since the epoch. */
    joinedAt: number;
    region: string;
    /** Players this one has blocked or been blocked by. */
    blocked: readonly string[];
    /** On a fair-play hold: paired only with other held players or ghosts. */
    held: boolean;
    /** Rated games with each opponent in the last 24 hours, by opponent id. */
    pairCounts: Readonly<Record<string, number>>;
}

function waited(ticket: Ticket, now: number): number {
    return (now - ticket.joinedAt) / 1000;
}

/** Whether another rated game between two players is allowed under the pair limit. */
export function ratedAllowed(gamesInPeriod: number): boolean {
    return gamesInPeriod < PAIR_LIMIT;
}

/** Rated games between a pair in the 24 hours before `now`, from their rated games' times. */
export function pairGames(times: readonly number[], now: number): number {
    return times.filter((at) => at <= now && now - at < PAIR_PERIOD_MS).length;
}

/** Whether two tickets in the same queue may be paired now. */
export function canPair(a: Ticket, b: Ticket, rated: boolean, now: number): boolean {
    if (a.playerId === b.playerId) {
        return false;
    }
    if (a.blocked.includes(b.playerId) || b.blocked.includes(a.playerId)) {
        return false;
    }
    if (a.held !== b.held) {
        return false;
    }
    if (rated) {
        const count = Math.max(a.pairCounts[b.playerId] ?? 0, b.pairCounts[a.playerId] ?? 0);
        if (!ratedAllowed(count)) {
            return false;
        }
    }
    const gap = Math.abs(a.rating - b.rating);
    return (
        gap <= searchWindow(waited(a, now), a.provisional) &&
        gap <= searchWindow(waited(b, now), b.provisional)
    );
}

/** The best opponent for a ticket: closest rating, then longest wait, then the same region. */
export function pickOpponent(
    ticket: Ticket,
    candidates: readonly Ticket[],
    rated: boolean,
    now: number,
): Ticket | null {
    let best: Ticket | null = null;
    for (const candidate of candidates) {
        if (!canPair(ticket, candidate, rated, now)) {
            continue;
        }
        if (best === null || better(ticket, candidate, best)) {
            best = candidate;
        }
    }
    return best;
}

function better(ticket: Ticket, candidate: Ticket, best: Ticket): boolean {
    const gap = Math.abs(ticket.rating - candidate.rating);
    const bestGap = Math.abs(ticket.rating - best.rating);
    if (gap !== bestGap) {
        return gap < bestGap;
    }
    if (candidate.joinedAt !== best.joinedAt) {
        return candidate.joinedAt < best.joinedAt;
    }
    const sameRegion = candidate.region === ticket.region;
    const bestSameRegion = best.region === ticket.region;
    if (sameRegion !== bestSameRegion) {
        return sameRegion;
    }
    return candidate.playerId < best.playerId;
}

/**
 * Pairs the queue once. The longest-waiting ticket picks first, so nobody waits behind a
 * newcomer. Tickets past the search limit are left for the caller to end.
 */
export function pairTickets(
    tickets: readonly Ticket[],
    rated: boolean,
    now: number,
): [Ticket, Ticket][] {
    const open = tickets
        .filter((ticket) => waited(ticket, now) < SEARCH_LIMIT_SECONDS)
        .sort((a, b) => a.joinedAt - b.joinedAt || (a.playerId < b.playerId ? -1 : 1));
    const taken = new Set<string>();
    const pairs: [Ticket, Ticket][] = [];
    for (const ticket of open) {
        if (taken.has(ticket.playerId)) {
            continue;
        }
        const rest = open.filter((other) => !taken.has(other.playerId));
        const opponent = pickOpponent(ticket, rest, rated, now);
        if (opponent !== null) {
            taken.add(ticket.playerId);
            taken.add(opponent.playerId);
            pairs.push([ticket, opponent]);
        }
    }
    return pairs;
}

export interface SearchState {
    window: number;
    /** Offer the ghost card. The search continues. */
    ghost: boolean;
    /** Offer a pace line: no ghost in range after 30 seconds. */
    pace: boolean;
    /** The search has stopped at 90 seconds. */
    stopped: boolean;
}

/** What the matchmaking screen offers after `seconds`, given whether a ghost is in range. */
export function searchState(
    seconds: number,
    provisional: boolean,
    ghostInRange: boolean,
): SearchState {
    return {
        window: searchWindow(seconds, provisional),
        ghost: ghostInRange && seconds >= GHOST_OFFER_SECONDS,
        pace: !ghostInRange && seconds >= PACE_OFFER_SECONDS,
        stopped: seconds >= SEARCH_LIMIT_SECONDS,
    };
}

/** A recorded seat that might be played back as a ghost. */
export interface GhostRun {
    matchId: string;
    seat: number;
    playerId: string;
    /** The recorded player's rating at the time of the run. */
    rating: number;
    /** When the run was recorded. */
    at: number;
    /** The recorded player's rated games in this mode. */
    games: number;
    provisional: boolean;
    /** The recorded player has an open fair-play hold. */
    held: boolean;
    /** The match ended normally (`ending = finished`). */
    finished: boolean;
    /** Times the run has been served. */
    uses: number;
}

export interface GhostSeeker {
    playerId: string;
    rating: number;
    friends: readonly string[];
    /** Runs this player has already met, as `matchId:seat`. */
    met: readonly string[];
}

/** Whether a run can be served to this player. */
export function ghostEligible(run: GhostRun, seeker: GhostSeeker, now: number): boolean {
    return (
        run.games >= GHOST_MIN_GAMES &&
        !run.provisional &&
        !run.held &&
        run.finished &&
        now - run.at <= GHOST_MAX_AGE_MS &&
        run.uses < GHOST_MAX_USES &&
        run.playerId !== seeker.playerId &&
        !seeker.friends.includes(run.playerId) &&
        !seeker.met.includes(`${run.matchId}:${run.seat}`) &&
        Math.abs(run.rating - seeker.rating) <= GHOST_RANGE
    );
}

/** The eligible run nearest the player's rating within ±100, the more recent on a tie. */
export function pickGhost(
    runs: readonly GhostRun[],
    seeker: GhostSeeker,
    now: number,
): GhostRun | null {
    let best: GhostRun | null = null;
    for (const run of runs) {
        if (!ghostEligible(run, seeker, now)) {
            continue;
        }
        if (best === null) {
            best = run;
            continue;
        }
        const gap = Math.abs(run.rating - seeker.rating);
        const bestGap = Math.abs(best.rating - seeker.rating);
        if (gap < bestGap || (gap === bestGap && run.at > best.at)) {
            best = run;
        }
    }
    return best;
}

/** Verified answer times for one question template at the player's rating. */
export interface PaceStat {
    /** Median answer time in milliseconds. */
    median: number;
    /** Spread as the standard deviation of the natural log of the answer time. */
    spread: number;
}

/** The fastest a pace line ever answers, so it stays inside human reach. */
export const PACE_FLOOR_MS = 350;

/**
 * Answer times for a pace line, one per question, each drawn around the median with the given
 * spread. `random` returns numbers in [0, 1), from a seeded generator so a pace line replays.
 */
export function paceTimes(stats: readonly PaceStat[], random: () => number): number[] {
    return stats.map((stat) => {
        const u = Math.max(Number.MIN_VALUE, random());
        const v = random();
        const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
        return Math.max(PACE_FLOOR_MS, Math.round(stat.median * Math.exp(stat.spread * z)));
    });
}
