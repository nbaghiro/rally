/**
 * Glicko-2, as in Glickman's "Example of the Glicko-2 system" (2013), with Rally's parameters:
 * start 1200 / 350 / 0.06, τ 0.5, a deviation between 45 and 350, one empty rating period per
 * idle day, and half-weight ghost duels.
 */

export interface Rating {
    rating: number;
    deviation: number;
    volatility: number;
}

/** One game in a rating period: the opponent's rating and deviation, and our score. */
export interface Game {
    rating: number;
    deviation: number;
    score: number;
}

export const START: Rating = { rating: 1200, deviation: 350, volatility: 0.06 };
export const TAU = 0.5;
export const DEVIATION_FLOOR = 45;
export const DEVIATION_CEILING = 350;

const SCALE = 173.7178;
const CENTRE = 1500;
const EPSILON = 0.000001;
const DAY_MS = 86_400_000;

function g(phi: number): number {
    return 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
}

function e(mu: number, muJ: number, phiJ: number): number {
    return 1 / (1 + Math.exp(-g(phiJ) * (mu - muJ)));
}

function clampDeviation(deviation: number): number {
    return Math.min(DEVIATION_CEILING, Math.max(DEVIATION_FLOOR, deviation));
}

/** The expected score against an opponent, from 0 to 1. */
export function expectedScore(player: Pick<Rating, "rating">, opponent: Game | Rating): number {
    return e(
        (player.rating - CENTRE) / SCALE,
        (opponent.rating - CENTRE) / SCALE,
        opponent.deviation / SCALE,
    );
}

/** The new volatility, by the Illinois algorithm in step 5 of Glickman's paper. */
function newVolatility(phi: number, sigma: number, delta: number, v: number, tau: number): number {
    const a = Math.log(sigma * sigma);
    const f = (x: number): number => {
        const ex = Math.exp(x);
        const top = ex * (delta * delta - phi * phi - v - ex);
        const bottom = 2 * (phi * phi + v + ex) ** 2;
        return top / bottom - (x - a) / (tau * tau);
    };
    let lower = a;
    let upper: number;
    if (delta * delta > phi * phi + v) {
        upper = Math.log(delta * delta - phi * phi - v);
    } else {
        let k = 1;
        while (f(a - k * tau) < 0) {
            k += 1;
        }
        upper = a - k * tau;
    }
    let fLower = f(lower);
    let fUpper = f(upper);
    while (Math.abs(upper - lower) > EPSILON) {
        const c = lower + ((lower - upper) * fLower) / (fUpper - fLower);
        const fC = f(c);
        if (fC * fUpper <= 0) {
            lower = upper;
            fLower = fUpper;
        } else {
            fLower /= 2;
        }
        upper = c;
        fUpper = fC;
    }
    return Math.exp(lower / 2);
}

/**
 * One rating period, exactly as Glickman describes it, with no floor or ceiling on the
 * deviation. An empty period only grows the deviation through the volatility.
 */
export function glicko2(player: Rating, games: readonly Game[], tau: number = TAU): Rating {
    const mu = (player.rating - CENTRE) / SCALE;
    const phi = player.deviation / SCALE;
    const sigma = player.volatility;
    if (games.length === 0) {
        return { ...player, deviation: Math.sqrt(phi * phi + sigma * sigma) * SCALE };
    }
    let vInverse = 0;
    let sum = 0;
    for (const game of games) {
        const muJ = (game.rating - CENTRE) / SCALE;
        const phiJ = game.deviation / SCALE;
        const expected = e(mu, muJ, phiJ);
        vInverse += g(phiJ) ** 2 * expected * (1 - expected);
        sum += g(phiJ) * (game.score - expected);
    }
    const v = 1 / vInverse;
    const delta = v * sum;
    const sigmaNew = newVolatility(phi, sigma, delta, v, tau);
    const phiStar = Math.sqrt(phi * phi + sigmaNew * sigmaNew);
    const phiNew = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
    const muNew = mu + phiNew * phiNew * sum;
    return { rating: muNew * SCALE + CENTRE, deviation: phiNew * SCALE, volatility: sigmaNew };
}

/** Whole days since the last rated game, each one an empty rating period. */
export function idleDays(playedAt: number, now: number): number {
    return Math.max(0, Math.floor((now - playedAt) / DAY_MS));
}

/** The deviation after the given number of empty rating periods, capped at the ceiling. */
export function idleDeviation(rating: Rating, days: number): number {
    if (days <= 0) {
        return rating.deviation;
    }
    const phi = rating.deviation / SCALE;
    const sigma = rating.volatility;
    const grown = Math.sqrt(phi * phi + days * sigma * sigma) * SCALE;
    return Math.min(DEVIATION_CEILING, grown);
}

/** The deviation shown to the player: the stored one grown by each idle day since it was set. */
export function displayedDeviation(rating: Rating, playedAt: number, now: number): number {
    return idleDeviation(rating, idleDays(playedAt, now));
}

export interface DuelSide {
    rating: Rating;
    /** When `rating` was last set: the last rated game or the last reset. */
    playedAt: number;
}

export interface DuelRating {
    /** The player's rating going in, with the deviation grown over idle days. */
    before: Rating;
    after: Rating;
    /** The opponent as rated against, with their deviation grown over idle days. */
    opponent: Game;
    expected: number;
    change: number;
    /** True when the change was halved because the opponent was a ghost. */
    half: boolean;
}

/**
 * Rates one side of a duel at its end. A ghost is the recorded player's rating at the time of
 * the run; the change is halved, and the caller leaves the recorded player untouched. Rating
 * the live opponent is a second call with the sides swapped.
 */
export function rateDuel(input: {
    player: DuelSide;
    opponent: DuelSide;
    score: number;
    ghost: boolean;
    now: number;
}): DuelRating {
    const before: Rating = {
        ...input.player.rating,
        deviation: displayedDeviation(input.player.rating, input.player.playedAt, input.now),
    };
    const opponent: Game = {
        rating: input.opponent.rating.rating,
        deviation: input.ghost
            ? input.opponent.rating.deviation
            : displayedDeviation(input.opponent.rating, input.opponent.playedAt, input.now),
        score: input.score,
    };
    const full = glicko2(before, [opponent]);
    const weight = input.ghost ? 0.5 : 1;
    const after: Rating = {
        rating: before.rating + (full.rating - before.rating) * weight,
        deviation: clampDeviation(before.deviation + (full.deviation - before.deviation) * weight),
        volatility: before.volatility + (full.volatility - before.volatility) * weight,
    };
    return {
        before,
        after,
        opponent,
        expected: expectedScore(before, opponent),
        change: after.rating - before.rating,
        half: input.ghost,
    };
}
