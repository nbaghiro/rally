/**
 * The daily puzzle (product.md 2.11): one Reach puzzle with a single shortest solution and five
 * Sprint questions, the same for everyone on a calendar date.
 */

import { addDays, daysBetween, utcDate, utcOf } from "./calendar.ts";
import { createRandom, seedFromText } from "./random.ts";
import {
    type Puzzle,
    type PuzzleShape,
    type ReachOp,
    type Step,
    drawPuzzle,
    replayPath,
    solve,
} from "./reach.ts";
import { type Question, sprintStream } from "./sprint.ts";

/** Five tiles, three small and two large, and exactly one shortest solution. */
export const DAILY_SHAPE: PuzzleShape = {
    small: 3,
    large: 2,
    minTarget: 100,
    maxTarget: 999,
    minSteps: 3,
    maxSteps: 4,
    minSolutions: 1,
    maxSolutions: 1,
};

/** Daily number N: the launch day is No. 1. */
export function dailyNumber(day: string, launchDay: string): number {
    return daysBetween(launchDay, day) + 1;
}

/**
 * Whether some place on Earth is on `day` at `nowMs`: between UTC−12 and UTC+14. The server
 * serves only those dates, so a changed device clock can't reveal tomorrow's puzzle.
 */
export function isServableDay(day: string, nowMs: number): boolean {
    const earliest = utcDate(nowMs - 12 * 3_600_000);
    const latest = utcDate(nowMs + 14 * 3_600_000);
    utcOf(day);
    return day >= earliest && day <= latest;
}

/** Whether a puzzle qualifies for the daily: in range, 3 or 4 steps, one shortest solution. */
export function isDailyPuzzle(tiles: readonly number[], target: number): boolean {
    if (tiles.includes(target)) return false;
    const found = solve(tiles).get(target);
    if (!found) return false;
    const { minTarget, maxTarget, minSteps, maxSteps } = DAILY_SHAPE;
    if (target < minTarget || target > maxTarget) return false;
    return found.steps >= minSteps && found.steps <= maxSteps && found.solutions === 1;
}

function dailyV1(day: string): Puzzle {
    utcOf(day);
    return drawPuzzle(createRandom(seedFromText(`daily:${day}`)), DAILY_SHAPE);
}

const DAILY_GENERATORS: Record<number, typeof dailyV1> = { 1: dailyV1 };

export const DAILY_VERSION = 1;

export function dailyPuzzle(version: number, day: string): Puzzle {
    const generator = DAILY_GENERATORS[version];
    if (!generator) throw new Error(`Unknown daily generator version ${version}`);
    return generator(day);
}

export type ScheduledPuzzle = { day: string; tiles: number[]; target: number; generator: number };

/** Rows for the `puzzles` table, one per day from `fromDay`, for the schedule in admin. */
export function buildDailyPool(version: number, fromDay: string, days: number): ScheduledPuzzle[] {
    return Array.from({ length: days }, (_, i) => {
        const day = addDays(fromDay, i);
        const { tiles, target } = dailyPuzzle(version, day);
        return { day, tiles, target, generator: version };
    });
}

/** Five a day: the same five Sprint questions for everyone, four warm-ups and a harder last. */
export function fiveADay(version: number, day: string): Question[] {
    utcOf(day);
    return sprintStream(version, seedFromText(`five:${day}`), 2, { length: 5 });
}

export type DailyPath = Pick<Step, "a" | "op" | "b">[];

export type DailyOutcome = {
    solved: boolean;
    /** Steps to the target when solved, or steps taken. */
    steps: number;
    ms: number;
    /** The closest value the path made, the target when solved. */
    closest: number;
};

/** Reads a stored attempt (`plays.path` and the two times) into its result. */
export function dailyOutcome(
    puzzle: { tiles: readonly number[]; target: number },
    path: DailyPath,
    openedAt: number,
    closedAt: number,
): DailyOutcome {
    const ms = Math.max(0, closedAt - openedAt);
    const board = replayPath(puzzle.tiles, puzzle.target, path);
    if (!board) {
        return { solved: false, steps: 0, ms, closest: closestTile(puzzle.tiles, puzzle.target) };
    }
    const hit = board.steps.findIndex((s) => s.value === puzzle.target);
    if (hit >= 0) return { solved: true, steps: hit + 1, ms, closest: puzzle.target };
    return { solved: false, steps: board.steps.length, ms, closest: board.closest };
}

function closestTile(tiles: readonly number[], target: number): number {
    return tiles.reduce((best, t) => (Math.abs(t - target) < Math.abs(best - target) ? t : best));
}

/** Solved first, then fewer steps, then less time; unsolved attempts by distance, then time. */
export function compareDaily(a: DailyOutcome, b: DailyOutcome, target: number): number {
    if (a.solved !== b.solved) return a.solved ? -1 : 1;
    if (a.solved) return a.steps - b.steps || a.ms - b.ms;
    return Math.abs(a.closest - target) - Math.abs(b.closest - target) || a.ms - b.ms;
}

export type FiveScore = { correct: number; ms: number };

/** `plays.five`: per-question times in ms, null for a miss. */
export function fiveScore(times: readonly (number | null)[]): FiveScore {
    const right = times.filter((t): t is number => t !== null);
    return { correct: right.length, ms: right.reduce((sum, t) => sum + t, 0) };
}

/** More correct answers first, then less total time. */
export function compareFive(a: FiveScore, b: FiveScore): number {
    return b.correct - a.correct || a.ms - b.ms;
}

/** The operators along a solved path, for the share grid's squares. */
export function pathOps(path: DailyPath): ReachOp[] {
    return path.map((s) => s.op);
}
