import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { createRandom } from "./random.ts";
import {
    type Expr,
    REACH_OPS,
    REACH_SHAPES,
    type ReachBand,
    type Tree,
    applyStep,
    buildReachPool,
    combine,
    distance,
    drawTiles,
    isSolved,
    reachBand,
    reachPuzzle,
    reachRound,
    reachStanding,
    reachVersions,
    replayPath,
    resetBoard,
    solve,
    startBoard,
    stepValue,
    tileExpr,
    treeToPath,
    undoStep,
} from "./reach.ts";

function hash(value: unknown): string {
    return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);
}

/**
 * Plays every sequence of moves the game allows, independently of the solver's subset search,
 * and records for each value the fewest steps and the distinct expressions at that count.
 */
function bruteForce(tiles: number[]): Map<number, { steps: number; keys: Set<string> }> {
    const found = new Map<number, { steps: number; keys: Set<string> }>();
    const record = (e: Expr, steps: number) => {
        const seen = found.get(e.value);
        if (!seen || steps < seen.steps) found.set(e.value, { steps, keys: new Set([e.key]) });
        else if (steps === seen.steps) seen.keys.add(e.key);
    };
    const leaves = (e: Expr): number =>
        e.kind === "tile" ? 1 : [...e.plus, ...e.minus].reduce((s, x) => s + leaves(x), 0);
    function play(board: Expr[]) {
        for (let i = 0; i < board.length; i++) {
            for (let j = 0; j < board.length; j++) {
                if (i === j) continue;
                for (const op of REACH_OPS) {
                    const made = combine(board[i] as Expr, op, board[j] as Expr);
                    if (!made) continue;
                    record(made, leaves(made) - 1);
                    play([...board.filter((_, k) => k !== i && k !== j), made]);
                }
            }
        }
    }
    const start = tiles.map(tileExpr);
    start.forEach((e) => record(e, 0));
    play(start);
    return found;
}

function evaluate(tree: Tree): number {
    if (typeof tree === "number") return tree;
    return stepValue(evaluate(tree.left), tree.op, evaluate(tree.right)) as number;
}

describe("reach board", () => {
    const target = 467;
    const tiles = [75, 6, 25, 8, 3];

    it("plays the designed daily: 75 × 6, + 25, − 8", () => {
        let board = startBoard(tiles, target);
        board = applyStep(board, 0, "×", 1, target)!;
        board = applyStep(board, 5, "+", 2, target)!;
        expect(board.tiles.at(-1)).toBe(475);
        expect(isSolved(board, target)).toBe(false);
        board = applyStep(board, 6, "-", 3, target)!;
        expect(isSolved(board, target)).toBe(true);
        expect(distance(board, target)).toBe(0);
    });

    it("offers only positive whole results and each tile once", () => {
        const board = startBoard(tiles, target);
        expect(applyStep(board, 1, "-", 0, target)).toBeNull();
        expect(applyStep(board, 0, "-", 0, target)).toBeNull();
        expect(applyStep(board, 0, "÷", 3, target)).toBeNull();
        expect(applyStep(board, 1, "÷", 4, target)?.tiles.at(-1)).toBe(2);
        const used = applyStep(board, 0, "+", 1, target)!;
        expect(applyStep(used, 0, "+", 2, target)).toBeNull();
        expect(stepValue(5, "-", 5)).toBeNull();
    });

    it("keeps the closest tile through undo and reset", () => {
        let board = startBoard([100, 4, 2], 404);
        board = applyStep(board, 0, "×", 1, 404)!;
        expect(distance(board, 404)).toBe(4);
        board = undoStep(board);
        expect(board.tiles).toEqual([100, 4, 2]);
        expect(board.used).toEqual([false, false, false]);
        expect(distance(board, 404)).toBe(4);
        board = applyStep(board, 1, "+", 2, 404)!;
        board = resetBoard(board);
        expect(board.steps).toEqual([]);
        expect(board.tiles).toEqual([100, 4, 2]);
    });

    it("replays a stored path and refuses a bad one", () => {
        const path = [
            { a: 0, op: "×" as const, b: 1 },
            { a: 5, op: "+" as const, b: 2 },
            { a: 6, op: "-" as const, b: 3 },
        ];
        expect(isSolved(replayPath(tiles, target, path)!, target)).toBe(true);
        expect(replayPath(tiles, target, [{ a: 0, op: "+", b: 0 }])).toBeNull();
    });
});

describe("reach solver", () => {
    it("agrees with brute-force play on steps and distinct solutions", () => {
        const r = createRandom(2026);
        const sets = [
            [75, 6, 25, 8, 3],
            [2, 2, 3, 3],
            [1, 1, 1, 1],
            ...Array.from({ length: 6 }, () => drawTiles(r, 4, 0)),
            ...Array.from({ length: 2 }, () => drawTiles(r, 4, 1)),
            ...Array.from({ length: 2 }, () => drawTiles(r, 3, 2)),
        ];
        for (const tiles of sets) {
            const brute = bruteForce(tiles);
            const solved = solve(tiles);
            expect([...solved.keys()].sort((a, b) => a - b)).toEqual(
                [...brute.keys()].sort((a, b) => a - b),
            );
            for (const [value, { steps, keys }] of brute) {
                const got = solved.get(value)!;
                expect({ value, steps: got.steps, solutions: got.solutions }).toEqual({
                    value,
                    steps,
                    solutions: keys.size,
                });
                expect(evaluate(got.example)).toBe(value);
            }
        }
    }, 60_000);

    it("finds the designed daily's single 3-step solution", () => {
        expect(solve([75, 6, 25, 8, 3]).get(467)).toMatchObject({ steps: 3, solutions: 1 });
    });

    it("counts regrouped and reordered sums as one solution", () => {
        // 1 + 2 + 4 in any grouping or order is one solution; 4 × 2 − 1 is the other.
        expect(solve([1, 2, 4]).get(7)).toMatchObject({ steps: 2, solutions: 2 });
    });

    it("turns a solution into steps a player could take", () => {
        const tiles = [75, 6, 25, 8, 3];
        const { example } = solve(tiles).get(467)!;
        const board = replayPath(tiles, 467, treeToPath(tiles, example));
        expect(board && isSolved(board, 467)).toBe(true);
    });
});

describe("reach generator, version 1", () => {
    const GOLDEN_V1: Record<string, string> = {
        "0:0": "037c1761e1f02e8c",
        "0:1": "1f807fac4ea717f4",
        "0:2": "2be2d6c7ce9bd766",
        "42:0": "f434de6eab97c9a6",
        "42:1": "ae533b831ac67557",
        "42:2": "ecfff0c88d69b398",
        "9007199254740991:0": "94331cec23d9f464",
        "9007199254740991:1": "4e477a549f8bf91e",
        "9007199254740991:2": "ad29d99535ebc170",
    };

    it("matches the committed golden hashes", () => {
        const actual: Record<string, string> = {};
        for (const seed of [0, 42, 9007199254740991]) {
            for (const band of [0, 1, 2] as ReachBand[]) {
                const rounds = Array.from({ length: 5 }, (_, round) => {
                    const { tiles, target } = reachPuzzle(1, seed, band, round);
                    return [tiles, target];
                });
                rounds.push(Object.values(reachPuzzle(1, seed, band, 2, 1)).slice(0, 2) as never);
                actual[`${seed}:${band}`] = hash(rounds);
            }
        }
        expect(actual).toEqual(GOLDEN_V1);
    });

    it("is selected by version", () => {
        expect(reachVersions()).toContain(1);
        expect(() => reachPuzzle(2, 1, 0, 0)).toThrow(/version 2/);
    });

    it("keeps every band's constraints over many seeds, each puzzle solvable", () => {
        for (const band of [0, 1, 2] as ReachBand[]) {
            const shape = REACH_SHAPES[band];
            for (let seed = 1; seed <= 40; seed++) {
                const p = reachPuzzle(1, seed * 104729, band, seed % 5);
                const small = p.tiles.filter((t) => t <= 10);
                expect(small).toHaveLength(shape.small);
                expect(p.tiles.length - small.length).toBe(shape.large);
                expect(p.tiles).not.toContain(p.target);
                expect(p.target).toBeGreaterThanOrEqual(shape.minTarget);
                expect(p.target).toBeLessThanOrEqual(shape.maxTarget);
                expect(p.steps).toBeGreaterThanOrEqual(shape.minSteps);
                expect(p.steps).toBeLessThanOrEqual(shape.maxSteps);
                expect(p.solutions).toBeGreaterThanOrEqual(shape.minSolutions);
                expect(p.solutions).toBeLessThanOrEqual(shape.maxSolutions);
                const board = replayPath(p.tiles, p.target, treeToPath(p.tiles, p.example));
                expect(board && isSolved(board, p.target)).toBe(true);
                for (const t of small)
                    expect(p.tiles.filter((x) => x === t).length).toBeLessThanOrEqual(2);
            }
        }
    }, 60_000);

    it("draws a different puzzle for a replayed round", () => {
        expect(reachPuzzle(1, 9, 1, 0, 1)).not.toEqual(reachPuzzle(1, 9, 1, 0, 0));
    });

    it("builds a pool for a band", () => {
        const pool = buildReachPool(1, 2, 5);
        expect(pool).toHaveLength(5);
        expect(new Set(pool.map((p) => p.difficulty)).size).toBeGreaterThanOrEqual(1);
    });

    it("splits bands at 1200 and 1600", () => {
        expect([1199, 1200, 1599, 1600].map(reachBand)).toEqual([0, 1, 1, 2]);
    });
});

describe("reach scoring", () => {
    const exact = (serverMs: number, clientMs = serverMs, rttMs = 40) => ({
        serverMs,
        clientMs,
        rttMs,
    });

    it("gives the round to the first exact answer", () => {
        expect(
            reachRound(
                [
                    { exact: exact(9000), distance: 0, distanceAtMs: 9000 },
                    { exact: exact(8000), distance: 0, distanceAtMs: 8000 },
                ],
                0,
            ),
        ).toEqual({ kind: "won", seat: 1 });
        expect(
            reachRound(
                [
                    { exact: exact(30_000), distance: 0, distanceAtMs: 1 },
                    { distance: 1, distanceAtMs: 2 },
                ],
                0,
            ),
        ).toEqual({ kind: "won", seat: 0 });
    });

    it("uses the latency rule for exact answers within 250 ms", () => {
        expect(
            reachRound(
                [
                    { exact: exact(8100, 7900, 300), distance: 0, distanceAtMs: 8100 },
                    { exact: exact(8000, 7990, 20), distance: 0, distanceAtMs: 8000 },
                ],
                0,
            ),
        ).toEqual({ kind: "won", seat: 0 });
    });

    it("at time, gives it to the closest, then to whoever got there first", () => {
        expect(
            reachRound(
                [
                    { distance: 3, distanceAtMs: 100 },
                    { distance: 8, distanceAtMs: 50 },
                ],
                0,
            ),
        ).toEqual({ kind: "won", seat: 0 });
        expect(
            reachRound(
                [
                    { distance: 3, distanceAtMs: 100 },
                    { distance: 3, distanceAtMs: 50 },
                ],
                0,
            ),
        ).toEqual({ kind: "won", seat: 1 });
    });

    it("replays a full tie once, then shares the point", () => {
        const tie = [
            { distance: 3, distanceAtMs: 100 },
            { distance: 3, distanceAtMs: 100 },
        ];
        expect(reachRound(tie, 0)).toEqual({ kind: "replay" });
        expect(reachRound(tie, 1)).toEqual({ kind: "shared", seats: [0, 1] });
    });

    it("plays best of five, first to three", () => {
        const a = { kind: "won" as const, seat: 0 };
        const b = { kind: "won" as const, seat: 1 };
        expect(reachStanding(2, [a, b, a]).over).toBe(false);
        const done = reachStanding(2, [a, b, { kind: "replay" }, a, a]);
        expect(done).toMatchObject({ points: [3, 1], rounds: 4, over: true, results: [1, 0] });
        const shared = reachStanding(2, [a, a, b, b, { kind: "shared", seats: [0, 1] }]);
        expect(shared).toMatchObject({ points: [3, 3], over: true, results: [0.5, 0.5] });
    });

    it("ranks rooms by points", () => {
        const s = reachStanding(3, [
            { kind: "won", seat: 2 },
            { kind: "won", seat: 2 },
            { kind: "won", seat: 0 },
        ]);
        expect(s.places).toEqual([1, 2, 0]);
        expect(s.results).toEqual([null, null, null]);
    });
});
