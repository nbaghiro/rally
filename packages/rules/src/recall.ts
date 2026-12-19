/**
 * Recall (product.md 2.6): the flashed sequences, their timing, and sudden-death scoring. A
 * released generator version never changes.
 */

import { type SeatResult, resultsFromPlaces } from "./outcome.ts";
import { type Random, createRandom, deriveSeed } from "./random.ts";

/** Recall bands: below 1100, 1100 to 1499, 1500 to 1799, 1800 and up. */
export type RecallBand = 0 | 1 | 2 | 3;

export function recallBand(rating: number): RecallBand {
    if (rating < 1100) return 0;
    if (rating < 1500) return 1;
    if (rating < 1800) return 2;
    return 3;
}

export function recallBandFor(ratings: readonly number[]): RecallBand {
    if (ratings.length === 0) throw new Error("A band needs at least one rating");
    return recallBand(ratings.reduce((sum, r) => sum + r, 0) / ratings.length);
}

type BandRules = { length: number; flashMs: number; floorMs: number; draw: (r: Random) => number };

const V1_BANDS: Record<RecallBand, BandRules> = {
    0: { length: 3, flashMs: 900, floorMs: 400, draw: (r) => r.int(1, 9) },
    1: {
        length: 4,
        flashMs: 800,
        floorMs: 330,
        draw: (r) => (r.chance(0.5) ? r.int(1, 9) : r.int(10, 30)),
    },
    2: { length: 4, flashMs: 750, floorMs: 280, draw: (r) => r.int(10, 99) },
    3: {
        length: 5,
        flashMs: 700,
        floorMs: 250,
        draw: (r) => (r.chance(0.2) ? r.int(100, 199) : r.int(10, 99)),
    },
};

/** Each number is followed by a blank, so a repeated number shows as two flashes. */
export const BLANK_MS = 100;
export const ANSWER_WINDOW_MS = 8_000;
export const MAX_ROUNDS = 20;
/** Each level after both players are right is this much faster per number. */
export const SPEED_UP = 0.92;
/** A number equal to the one before is kept with this chance, otherwise drawn again once. */
const REPEAT_KEPT = 0.1;

export type RecallRound = {
    numbers: number[];
    flashMs: number;
    sum: number;
};

/** The flash time at a level: 8% faster per level, never below the band's floor. */
export function flashTime(band: RecallBand, level: number): number {
    const rules = V1_BANDS[band];
    return Math.max(rules.floorMs, Math.round(rules.flashMs * SPEED_UP ** level));
}

function recallV1(seed: number, band: RecallBand, level: number, attempt: number): RecallRound {
    const rules = V1_BANDS[band];
    const r = createRandom(deriveSeed(seed, "recall", level, attempt));
    const numbers: number[] = [];
    for (let i = 0; i < rules.length + level; i++) {
        let n = rules.draw(r);
        if (n === numbers[i - 1] && !r.chance(REPEAT_KEPT)) n = rules.draw(r);
        numbers.push(n);
    }
    return { numbers, flashMs: flashTime(band, level), sum: numbers.reduce((s, n) => s + n, 0) };
}

const RECALL_GENERATORS: Record<number, typeof recallV1> = { 1: recallV1 };

export const RECALL_VERSION = 1;

export function recallVersions(): number[] {
    return Object.keys(RECALL_GENERATORS).map(Number);
}

/**
 * The sequence for one round. `level` counts the rounds both players got right, so it sets the
 * length and speed; `attempt` counts replays at that level after a double miss.
 */
export function recallRound(
    version: number,
    seed: number,
    band: RecallBand,
    level: number,
    attempt = 0,
): RecallRound {
    const generator = RECALL_GENERATORS[version];
    if (!generator) throw new Error(`Unknown Recall generator version ${version}`);
    return generator(seed, band, level, attempt);
}

export type RecallSchedule = {
    /** When each number appears, in ms after the round's start time. */
    showAt: number[];
    /** When the answer field opens: after the last number and its blank. */
    answerOpensAt: number;
    answerClosesAt: number;
};

/** The flash schedule clients run against their synced clocks. */
export function recallSchedule(round: Pick<RecallRound, "numbers" | "flashMs">): RecallSchedule {
    const slot = round.flashMs + BLANK_MS;
    const answerOpensAt = round.numbers.length * slot;
    return {
        showAt: round.numbers.map((_, i) => i * slot),
        answerOpensAt,
        answerClosesAt: answerOpensAt + ANSWER_WINDOW_MS,
    };
}

/** One seat's answer in a round: right with the time from the field opening, or not. */
export type RecallAnswer = { correct: true; ms: number } | { correct: false };

export type RecallStanding = {
    /** The level the next round is played at, and its replay attempt. */
    level: number;
    attempt: number;
    /** Seats still in. */
    alive: number[];
    over: boolean;
    places: number[];
    results: SeatResult[];
};

/**
 * Sudden death. Seats who are right go on and the rest are out; if only one is right it wins.
 * If everyone left is wrong the round is replayed with a new sequence; two such rounds in a row,
 * or 20 rounds in all, end the match on the lowest total time over rounds everyone left answered
 * correctly. Rooms of three or more eliminate the same way, last seat standing first.
 */
export function recallStanding(seats: number, rounds: readonly RecallAnswer[][]): RecallStanding {
    let alive = Array.from({ length: seats }, (_, i) => i);
    const outIn: number[] = Array.from({ length: seats }, () => Infinity);
    const total = Array.from({ length: seats }, () => 0);
    let level = 0;
    let attempt = 0;
    let doubleMisses = 0;
    let over = false;
    let byTime = false;
    rounds.forEach((answers, roundIndex) => {
        if (over) return;
        const right = alive.filter((s) => answers[s]?.correct === true);
        if (right.length === 0) {
            doubleMisses++;
            attempt++;
            if (doubleMisses >= 2) {
                over = true;
                byTime = true;
            }
        } else {
            doubleMisses = 0;
            for (const s of right) {
                const answer = answers[s] as { correct: true; ms: number };
                total[s] = (total[s] ?? 0) + answer.ms;
            }
            for (const s of alive) if (!right.includes(s)) outIn[s] = roundIndex;
            alive = right;
            level++;
            attempt = 0;
            if (alive.length === 1) over = true;
        }
        if (!over && roundIndex + 1 >= MAX_ROUNDS) {
            over = true;
            byTime = true;
        }
    });
    const places = Array.from({ length: seats }, (_, s) => {
        if (alive.includes(s)) {
            if (!byTime) return 0;
            return alive.filter((o) => (total[o] as number) < (total[s] as number)).length;
        }
        const outRound = outIn[s] as number;
        return (
            alive.length +
            Array.from({ length: seats }).filter(
                (_, o) => (outIn[o] as number) > outRound && !alive.includes(o),
            ).length
        );
    });
    return {
        level,
        attempt,
        alive,
        over,
        places: over ? places : places.map(() => 0),
        results: over ? resultsFromPlaces(places) : places.map(() => null),
    };
}

/** The score of a seat from its stored `answers` rows: rounds it answered correctly. */
export function recallScore(rows: readonly { ms: number | null }[]): number {
    return rows.filter((row) => row.ms !== null).length;
}
