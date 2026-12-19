/**
 * The daily puzzle (product.md 2.11): one Reach puzzle with a single shortest solution and five
 * Sprint questions, the same for everyone on a calendar date.
 */

import { addDays, daysBetween, utcDate, utcOf } from "./calendar.ts";
import { createRandom, seedFromText } from "./random.ts";
import {
    type Board,
    type Puzzle,
    type PuzzleShape,
    type ReachOp,
    type Step,
    applyStep,
    drawPuzzle,
    solve,
    startBoard,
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

/**
 * A stored attempt's steps (`plays.path`) by value, as the player read them: 75 × 6, then 450 + 25.
 * Each value is one of the tiles still on the board, so the same steps replay the same way.
 */
export type DailyPath = { a: number; op: ReachOp; b: number }[];

/** Replays steps given by value on a fresh board; null if any step is impossible. */
export function boardFromValues(
    tiles: readonly number[],
    target: number,
    path: DailyPath,
): Board | null {
    let board: Board | null = startBoard(tiles, target);
    for (const step of path) {
        if (!board) return null;
        const open: Board = board;
        const a = open.tiles.findIndex((t, i) => t === step.a && !open.used[i]);
        const b = open.tiles.findIndex((t, i) => t === step.b && !open.used[i] && i !== a);
        if (a < 0 || b < 0) return null;
        board = applyStep(open, a, step.op, b, target);
    }
    return board;
}

/** Steps by board index, as the duel screens make them, written by value for storage. */
export function valuesOf(
    tiles: readonly number[],
    steps: readonly Pick<Step, "a" | "op" | "b">[],
): DailyPath {
    const made = [...tiles];
    return steps.map((step) => {
        const a = made[step.a] as number;
        const b = made[step.b] as number;
        made.push(
            step.op === "+" ? a + b : step.op === "-" ? a - b : step.op === "×" ? a * b : a / b,
        );
        return { a, op: step.op, b };
    });
}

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
    const board = boardFromValues(puzzle.tiles, puzzle.target, path);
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

/** One square per operator in the share grid, so the path's shape shows without its numbers. */
export const SHARE_SQUARES: Readonly<Record<ReachOp, string>> = {
    "+": "🟧",
    "-": "🟦",
    "×": "🟥",
    "÷": "🟨",
};

const FIVE_RIGHT = "🟩";
const FIVE_MISS = "⬜";

function clock(ms: number): string {
    const seconds = Math.floor(ms / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * The share text (product.md 2.11): "Rally Daily 214 · 467 in 3 steps · 0:31", then one square
 * per step coloured by operator and a row of five for five a day. An unsolved attempt says how
 * close it got instead of the step count.
 */
export function shareText(input: {
    name: string;
    number: number;
    target: number;
    outcome: DailyOutcome;
    path: DailyPath;
    five: readonly (number | null)[];
}): string {
    const { outcome } = input;
    const reached = outcome.solved
        ? `${input.target} in ${outcome.steps} ${outcome.steps === 1 ? "step" : "steps"}`
        : `${outcome.closest} of ${input.target}`;
    const lines = [`${input.name} Daily ${input.number} · ${reached} · ${clock(outcome.ms)}`];
    const steps = input.path.slice(0, outcome.solved ? outcome.steps : input.path.length);
    if (steps.length > 0) lines.push(steps.map((s) => SHARE_SQUARES[s.op]).join(""));
    if (input.five.length > 0) {
        lines.push(input.five.map((t) => (t === null ? FIVE_MISS : FIVE_RIGHT)).join(""));
    }
    return lines.join("\n");
}
