import type { ScheduledDay } from "@rally/contract/admin";
import { DAILY_SHAPE, DAILY_VERSION, dailyNumber, isDailyPuzzle } from "@rally/rules/daily";
import { createRandom, deriveSeed, seedFromText } from "@rally/rules/random";
import { difficulty, drawPuzzle, solve } from "@rally/rules/reach";

import { solutionSteps } from "./replay.ts";

// The daily schedule's numbers, worked out in the console with the rules package: the shortest
// solution and difficulty of each scheduled puzzle, and replacements to choose from for a swap.

export type PuzzleFacts = {
    tiles: number[];
    target: number;
    generator: number;
    /** Null when the target can't be reached, which a valid daily never allows. */
    steps: number | null;
    solutions: number;
    difficulty: number | null;
    solution: string[];
    /** It fits the daily's shape: 3 or 4 steps and exactly one solution. */
    valid: boolean;
};

export function puzzleFacts(p: {
    tiles: number[];
    target: number;
    generator: number;
}): PuzzleFacts {
    const reached = solve(p.tiles).get(p.target);
    return {
        tiles: p.tiles,
        target: p.target,
        generator: p.generator,
        steps: reached?.steps ?? null,
        solutions: reached?.solutions ?? 0,
        difficulty: reached ? difficulty(reached.steps, reached.solutions) : null,
        solution: reached ? solutionSteps(reached.example) : [],
        valid: isDailyPuzzle(p.tiles, p.target),
    };
}

export type DayRow = ScheduledDay & { number: number; facts: PuzzleFacts };

export function dayRows(days: readonly ScheduledDay[], launchDay: string): DayRow[] {
    return days.map((day) => ({
        ...day,
        number: dailyNumber(day.day, launchDay),
        facts: puzzleFacts(day),
    }));
}

/**
 * Replacement puzzles for a day, drawn from the day's own seed so the same list comes back each
 * time the swap opens. Each one fits the daily's shape and differs from the current puzzle.
 */
export function alternatives(
    day: string,
    current: { tiles: number[]; target: number },
    count = 4,
): PuzzleFacts[] {
    const random = createRandom(deriveSeed(seedFromText(`daily:${day}`), "swap"));
    const out: PuzzleFacts[] = [];
    const seen = new Set([key(current)]);
    for (let tries = 0; out.length < count && tries < count * 10; tries++) {
        const { tiles, target } = drawPuzzle(random, DAILY_SHAPE);
        if (seen.has(key({ tiles, target }))) continue;
        seen.add(key({ tiles, target }));
        out.push(puzzleFacts({ tiles, target, generator: DAILY_VERSION }));
    }
    return out;
}

function key(p: { tiles: number[]; target: number }): string {
    return `${[...p.tiles].sort((a, b) => a - b).join(",")}:${p.target}`;
}
