/**
 * Reach (product.md 2.5): the board a player works on, the solver, the seeded puzzle generator
 * and round and match scoring. As with Sprint, a released generator version never changes.
 */

import { type Finish, compareFinishes } from "./latency.ts";
import { type SeatResult, resultsFromPlaces } from "./outcome.ts";
import { type Random, createRandom, deriveSeed } from "./random.ts";

export type ReachOp = "+" | "-" | "×" | "÷";

export const REACH_OPS: readonly ReachOp[] = ["+", "-", "×", "÷"];

/** A step's value, or null when the rules don't offer it: results must be positive whole numbers. */
export function stepValue(x: number, op: ReachOp, y: number): number | null {
    if (op === "+") return x + y;
    if (op === "×") return x * y;
    if (op === "-") return x > y ? x - y : null;
    return y > 0 && x % y === 0 ? x / y : null;
}

// The board

export type Step = { a: number; op: ReachOp; b: number; value: number };

export type Board = {
    /** Starting tiles, then one made tile per step, in order. */
    tiles: number[];
    used: boolean[];
    steps: Step[];
    /** The closest value any tile has had this round, undone ones included. */
    closest: number;
};

export function startBoard(tiles: readonly number[], target: number): Board {
    const closest = tiles.reduce((best, t) => closer(best, t, target), tiles[0] ?? 0);
    return { tiles: [...tiles], used: tiles.map(() => false), steps: [], closest };
}

function closer(best: number, value: number, target: number): number {
    return Math.abs(value - target) < Math.abs(best - target) ? value : best;
}

/** Combines tiles `a` and `b` into a new tile, or returns null if the step isn't allowed. */
export function applyStep(
    board: Board,
    a: number,
    op: ReachOp,
    b: number,
    target: number,
): Board | null {
    if (a === b || board.used[a] !== false || board.used[b] !== false) return null;
    const value = stepValue(board.tiles[a] as number, op, board.tiles[b] as number);
    if (value === null) return null;
    const used = [...board.used, false];
    used[a] = true;
    used[b] = true;
    return {
        tiles: [...board.tiles, value],
        used,
        steps: [...board.steps, { a, op, b, value }],
        closest: closer(board.closest, value, target),
    };
}

export function undoStep(board: Board): Board {
    const last = board.steps.at(-1);
    if (!last) return board;
    const used = board.used.slice(0, -1);
    used[last.a] = false;
    used[last.b] = false;
    return { ...board, tiles: board.tiles.slice(0, -1), used, steps: board.steps.slice(0, -1) };
}

export function resetBoard(board: Board): Board {
    const starting = board.tiles.length - board.steps.length;
    return {
        tiles: board.tiles.slice(0, starting),
        used: board.used.slice(0, starting).map(() => false),
        steps: [],
        closest: board.closest,
    };
}

/** The round submits itself as soon as a made tile equals the target. */
export function isSolved(board: Board, target: number): boolean {
    return board.steps.at(-1)?.value === target;
}

export function distance(board: Board, target: number): number {
    return Math.abs(board.closest - target);
}

/** Replays stored steps (`plays.path`) on a fresh board; null if any step is invalid. */
export function replayPath(
    tiles: readonly number[],
    target: number,
    path: readonly Pick<Step, "a" | "op" | "b">[],
): Board | null {
    let board: Board | null = startBoard(tiles, target);
    for (const step of path) {
        if (!board) return null;
        board = applyStep(board, step.a, step.op, step.b, target);
    }
    return board;
}

// The solver

/** One way to write a value, for showing a solution: a tile or two trees and an operator. */
export type Tree = number | { left: Tree; op: ReachOp; right: Tree };

/**
 * An expression in canonical form. Sums and differences flatten into positive and negative
 * terms, products and quotients into numerators and denominators, so regrouping or reordering
 * the same calculation (75 × 6 + 25 − 8 in any order) counts as one solution.
 */
export type Expr = {
    value: number;
    key: string;
    kind: "tile" | "sum" | "product";
    plus: Expr[];
    minus: Expr[];
    tree: Tree;
};

export function tileExpr(value: number): Expr {
    return { value, key: String(value), kind: "tile", plus: [], minus: [], tree: value };
}

function canonical(kind: "sum" | "product", plus: Expr[], minus: Expr[]): string {
    const keys = (list: Expr[]) =>
        list
            .map((e) => e.key)
            .sort()
            .join(",");
    return `${kind === "sum" ? "S" : "P"}(${keys(plus)}|${keys(minus)})`;
}

/** Combines two expressions, or null when the step isn't allowed. */
export function combine(x: Expr, op: ReachOp, y: Expr): Expr | null {
    const value = stepValue(x.value, op, y.value);
    if (value === null) return null;
    const kind = op === "+" || op === "-" ? "sum" : "product";
    const plusOf = (e: Expr) => (e.kind === kind ? e.plus : [e]);
    const minusOf = (e: Expr) => (e.kind === kind ? e.minus : []);
    const direct = op === "+" || op === "×";
    const plus = [...plusOf(x), ...(direct ? plusOf(y) : minusOf(y))];
    const minus = [...minusOf(x), ...(direct ? minusOf(y) : plusOf(y))];
    return {
        value,
        key: canonical(kind, plus, minus),
        kind,
        plus,
        minus,
        tree: { left: x.tree, op, right: y.tree },
    };
}

export type Reachable = {
    /** Fewest steps to make the value. */
    steps: number;
    /** Distinct solutions with that many steps. */
    solutions: number;
    /** One shortest solution. */
    example: Tree;
};

/**
 * Every value reachable from the tiles, with the fewest steps and the number of distinct
 * shortest solutions. Works over subsets of tiles, so five or six tiles take milliseconds.
 */
export function solve(tiles: readonly number[]): Map<number, Reachable> {
    const n = tiles.length;
    if (n === 0 || n > 6) throw new Error("The solver takes one to six tiles");
    const memo: Map<number, Map<string, Expr>>[] = [];
    for (let mask = 1; mask < 1 << n; mask++) {
        const exprs = new Map<number, Map<string, Expr>>();
        memo[mask] = exprs;
        const add = (e: Expr | null) => {
            if (!e) return;
            let byKey = exprs.get(e.value);
            if (!byKey) exprs.set(e.value, (byKey = new Map()));
            if (!byKey.has(e.key)) byKey.set(e.key, e);
        };
        if ((mask & (mask - 1)) === 0) {
            add(tileExpr(tiles[Math.log2(mask)] as number));
            continue;
        }
        const low = mask & -mask;
        for (let sub = (mask - 1) & mask; sub > 0; sub = (sub - 1) & mask) {
            if ((sub & low) === 0) continue;
            const left = memo[sub] as Map<number, Map<string, Expr>>;
            const right = memo[mask ^ sub] as Map<number, Map<string, Expr>>;
            for (const xs of left.values()) {
                for (const x of xs.values()) {
                    for (const ys of right.values()) {
                        for (const y of ys.values()) {
                            add(combine(x, "+", y));
                            add(combine(x, "×", y));
                            add(combine(x, "-", y) ?? combine(y, "-", x));
                            add(combine(x, "÷", y));
                            add(combine(y, "÷", x));
                        }
                    }
                }
            }
        }
    }
    const found = new Map<number, { steps: number; keys: Map<string, Expr> }>();
    for (let mask = 1; mask < 1 << n; mask++) {
        const steps = popcount(mask) - 1;
        for (const [value, byKey] of memo[mask] as Map<number, Map<string, Expr>>) {
            const seen = found.get(value);
            if (!seen || steps < seen.steps) {
                found.set(value, { steps, keys: new Map(byKey) });
            } else if (steps === seen.steps) {
                for (const [key, e] of byKey) if (!seen.keys.has(key)) seen.keys.set(key, e);
            }
        }
    }
    const result = new Map<number, Reachable>();
    for (const [value, { steps, keys }] of found) {
        const first = [...keys.keys()].sort()[0] as string;
        const example = (keys.get(first) as Expr).tree;
        result.set(value, { steps, solutions: keys.size, example });
    }
    return result;
}

function popcount(mask: number): number {
    let count = 0;
    for (let m = mask; m > 0; m &= m - 1) count++;
    return count;
}

/** A tree as the steps a player would take, starting tiles first, made tiles appended. */
export function treeToPath(tiles: readonly number[], tree: Tree): Pick<Step, "a" | "op" | "b">[] {
    const board = [...tiles];
    const used = tiles.map(() => false);
    const path: Pick<Step, "a" | "op" | "b">[] = [];
    function place(t: Tree): number {
        if (typeof t === "number") {
            const i = board.findIndex((v, k) => v === t && !used[k] && k < tiles.length);
            if (i < 0) throw new Error(`Tile ${t} isn't on the board`);
            used[i] = true;
            return i;
        }
        const a = place(t.left);
        const b = place(t.right);
        const value = stepValue(board[a] as number, t.op, board[b] as number);
        if (value === null) throw new Error("The tree has a step the rules don't allow");
        board.push(value);
        used.push(true);
        path.push({ a, op: t.op, b });
        return board.length - 1;
    }
    place(tree);
    return path;
}

// Puzzles

export const SMALL_TILES: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
export const LARGE_TILES: readonly number[] = [12, 15, 20, 25, 50, 75, 100];

/** Reach bands: below 1200, 1200 to 1599, 1600 and up. */
export type ReachBand = 0 | 1 | 2;

export function reachBand(rating: number): ReachBand {
    if (rating < 1200) return 0;
    if (rating < 1600) return 1;
    return 2;
}

export function reachBandFor(ratings: readonly number[]): ReachBand {
    if (ratings.length === 0) throw new Error("A band needs at least one rating");
    return reachBand(ratings.reduce((sum, r) => sum + r, 0) / ratings.length);
}

export type PuzzleShape = {
    small: number;
    large: number;
    minTarget: number;
    maxTarget: number;
    minSteps: number;
    maxSteps: number;
    minSolutions: number;
    maxSolutions: number;
};

export const REACH_SHAPES: Record<ReachBand, PuzzleShape> = {
    0: {
        small: 4,
        large: 0,
        minTarget: 10,
        maxTarget: 99,
        minSteps: 2,
        maxSteps: 2,
        minSolutions: 3,
        maxSolutions: Infinity,
    },
    1: {
        small: 4,
        large: 1,
        minTarget: 100,
        maxTarget: 499,
        minSteps: 2,
        maxSteps: 3,
        minSolutions: 5,
        maxSolutions: Infinity,
    },
    2: {
        small: 3,
        large: 2,
        minTarget: 100,
        maxTarget: 999,
        minSteps: 3,
        maxSteps: 4,
        minSolutions: 1,
        maxSolutions: 5,
    },
};

export type Puzzle = {
    tiles: number[];
    target: number;
    steps: number;
    solutions: number;
    difficulty: number;
    /** One shortest solution. */
    example: Tree;
};

/** Rises with the steps needed and falls with the number of solutions. */
export function difficulty(steps: number, solutions: number): number {
    return steps * 3 - Math.min(3, Math.floor(Math.log2(Math.max(1, solutions))));
}

/** Small tiles come from a deck with two of each, large tiles from the pool without repeats. */
export function drawTiles(r: Random, small: number, large: number): number[] {
    const deck = [...SMALL_TILES, ...SMALL_TILES];
    const pool = [...LARGE_TILES];
    const tiles: number[] = [];
    for (let i = 0; i < large; i++)
        tiles.push(pool.splice(r.int(0, pool.length - 1), 1)[0] as number);
    for (let i = 0; i < small; i++)
        tiles.push(deck.splice(r.int(0, deck.length - 1), 1)[0] as number);
    return tiles;
}

/** The values a shape accepts as targets, ascending. */
export function candidates(solved: Map<number, Reachable>, shape: PuzzleShape): number[] {
    const out: number[] = [];
    for (const [value, { steps, solutions }] of solved) {
        if (value < shape.minTarget || value > shape.maxTarget) continue;
        if (steps < shape.minSteps || steps > shape.maxSteps) continue;
        if (solutions < shape.minSolutions || solutions > shape.maxSolutions) continue;
        out.push(value);
    }
    return out.sort((a, b) => a - b);
}

/** Draws tiles until a target fits the shape. Every puzzle it returns is solvable. */
export function drawPuzzle(r: Random, shape: PuzzleShape): Puzzle {
    for (let tries = 0; tries < 200; tries++) {
        const tiles = drawTiles(r, shape.small, shape.large);
        const solved = solve(tiles);
        const options = candidates(solved, shape);
        if (options.length === 0) continue;
        const target = r.pick(options);
        const { steps, solutions, example } = solved.get(target) as Reachable;
        return {
            tiles,
            target,
            steps,
            solutions,
            difficulty: difficulty(steps, solutions),
            example,
        };
    }
    throw new Error("No puzzle fits this shape");
}

function reachV1(seed: number, band: ReachBand, round: number, attempt: number): Puzzle {
    return drawPuzzle(createRandom(deriveSeed(seed, "reach", round, attempt)), REACH_SHAPES[band]);
}

type ReachGenerator = typeof reachV1;

const REACH_GENERATORS: Record<number, ReachGenerator> = { 1: reachV1 };

export const REACH_VERSION = 1;

export function reachVersions(): number[] {
    return Object.keys(REACH_GENERATORS).map(Number);
}

/**
 * The puzzle for one round of a match. `attempt` is 1 for the replay of a tied round. Each
 * round is drawn from its own child seed, so the object can generate them all at match start.
 */
export function reachPuzzle(
    version: number,
    seed: number,
    band: ReachBand,
    round: number,
    attempt = 0,
): Puzzle {
    const generator = REACH_GENERATORS[version];
    if (!generator) throw new Error(`Unknown Reach generator version ${version}`);
    return generator(seed, band, round, attempt);
}

/** A pool of puzzles for one band, built offline and tagged by difficulty. */
export function buildReachPool(seed: number, band: ReachBand, count: number): Puzzle[] {
    const r = createRandom(deriveSeed(seed, "reach-pool", band));
    return Array.from({ length: count }, () => drawPuzzle(r, REACH_SHAPES[band]));
}

// Scoring

export const REACH_ROUND_MS = 40_000;
export const REACH_PAUSE_MS = 3_000;
export const REACH_BEST_OF = 5;

export type ReachRoundSeat = {
    /** Present when the seat made the target. */
    exact?: Finish;
    /** The best distance from the target the seat reached, and when it first reached it. */
    distance: number;
    distanceAtMs: number;
};

export type ReachRound =
    { kind: "won"; seat: number } | { kind: "replay" } | { kind: "shared"; seats: number[] };

/**
 * The first exact answer wins the round, by the latency rule. Otherwise the closest best tile
 * wins, then whoever reached it first. A full tie replays the round once, then is shared.
 */
export function reachRound(seats: readonly ReachRoundSeat[], attempt: number): ReachRound {
    const exact = seats.map((s, i) => ({ s, i })).filter(({ s }) => s.exact !== undefined);
    if (exact.length > 0) {
        const sorted = exact.sort((x, y) =>
            compareFinishes(x.s.exact as Finish, y.s.exact as Finish),
        );
        const first = sorted[0] as { i: number; s: ReachRoundSeat };
        const tied = sorted.filter(
            ({ s }) => compareFinishes(s.exact as Finish, first.s.exact as Finish) === 0,
        );
        return settle(
            tied.map(({ i }) => i),
            attempt,
        );
    }
    const best = Math.min(...seats.map((s) => s.distance));
    const closest = seats.map((s, i) => ({ s, i })).filter(({ s }) => s.distance === best);
    const earliest = Math.min(...closest.map(({ s }) => s.distanceAtMs));
    return settle(
        closest.filter(({ s }) => s.distanceAtMs === earliest).map(({ i }) => i),
        attempt,
    );
}

function settle(tied: number[], attempt: number): ReachRound {
    if (tied.length === 1) return { kind: "won", seat: tied[0] as number };
    return attempt === 0 ? { kind: "replay" } : { kind: "shared", seats: tied };
}

export type ReachStanding = {
    points: number[];
    /** Rounds decided so far; replays don't count. */
    rounds: number;
    over: boolean;
    places: number[];
    results: SeatResult[];
};

/** Best of five: the first to three wins; after five rounds, more points wins, equal is a draw. */
export function reachStanding(
    seats: number,
    rounds: readonly ReachRound[],
    bestOf: number = REACH_BEST_OF,
): ReachStanding {
    const points = Array.from({ length: seats }, () => 0);
    let decided = 0;
    for (const round of rounds) {
        if (round.kind === "replay") continue;
        decided++;
        const winners = round.kind === "won" ? [round.seat] : round.seats;
        for (const seat of winners) points[seat] = (points[seat] ?? 0) + 1;
    }
    const need = Math.floor(bestOf / 2) + 1;
    const over = decided >= bestOf || points.some((p) => p >= need);
    const places = points.map((p) => points.filter((q) => q > p).length);
    return { points, rounds: decided, over, places, results: resultsFromPlaces(places) };
}
