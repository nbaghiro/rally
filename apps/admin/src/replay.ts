import type { LoggedAnswer, MatchFile } from "@rally/contract/admin";
import {
    type ReachBand,
    type ReachOp,
    type Tree,
    reachPuzzle,
    stepValue,
} from "@rally/rules/reach";
import {
    type RecallAnswer,
    type RecallBand,
    recallRound,
    recallStanding,
} from "@rally/rules/recall";
import { FIRST_KEY_FLOOR_MS } from "@rally/rules/suspicion";
import {
    SPRINT_LENGTH,
    type SprintBand,
    questionText,
    sprintStream,
    sprintTemplate,
} from "@rally/rules/sprint";

// The match inspector's replay: the questions, puzzles or sequences rebuilt from the match's
// seed, generator and band with the same rules package the Duel used, lined up with each seat's
// stored answers and the client figures from the R2 log.

export type SeatCell = {
    seat: number;
    reached: boolean;
    ms: number | null;
    wrong: number;
    value: number | null;
    clientMs: number | null;
    firstKey: number | null;
    keys: number[];
    /** Answered faster than the human floor for the template. */
    belowFloor: boolean;
    fastFirstKey: boolean;
};

export type ReplayItem = {
    idx: number;
    template: number;
    /** Template name for Sprint, `Round 2` for Reach and Recall. */
    label: string;
    prompt: string;
    answer: string;
    /** Reach: one shortest solution as steps. Recall: the flashed numbers and their speed. */
    notes: string[];
    floor: number | null;
    cells: SeatCell[];
};

export type Replay = { items: ReplayItem[]; error: string | null };

type Row = {
    idx: number;
    template: number;
    ms: number | null;
    wrong: number;
    value: number | null;
};

const SHOWN_OP: Record<ReachOp, string> = { "+": "+", "-": "−", "×": "×", "÷": "÷" };

/** A solution tree as the steps a player would type: `75 × 6 = 450`, then `450 + 17 = 467`. */
export function solutionSteps(tree: Tree): string[] {
    const steps: string[] = [];
    function walk(t: Tree): number {
        if (typeof t === "number") return t;
        const a = walk(t.left);
        const b = walk(t.right);
        const value = stepValue(a, t.op, b) ?? NaN;
        steps.push(`${a} ${SHOWN_OP[t.op]} ${b} = ${value}`);
        return value;
    }
    walk(tree);
    return steps;
}

function loggedBySeat(match: MatchFile): Map<number, Map<number, LoggedAnswer>> {
    const out = new Map<number, Map<number, LoggedAnswer>>();
    for (const seat of match.log?.seats ?? []) {
        const byIdx = new Map<number, LoggedAnswer>();
        // The log keeps every attempt; the last entry for an index is the one the server kept.
        for (const answer of seat.played) byIdx.set(answer.idx, answer);
        out.set(seat.seat, byIdx);
    }
    return out;
}

function cellsFor(match: MatchFile, idx: number, floor: number | null): SeatCell[] {
    const logged = loggedBySeat(match);
    return match.seats.map((seat) => {
        const row: Row | undefined = seat.answers.find((a) => a.idx === idx);
        const log = logged.get(seat.seat)?.get(idx);
        const ms = row?.ms ?? null;
        const firstKey = log?.firstKey ?? null;
        return {
            seat: seat.seat,
            reached: row !== undefined,
            ms,
            wrong: row?.wrong ?? 0,
            value: row?.value ?? null,
            clientMs: log?.clientMs ?? null,
            firstKey,
            keys: log?.keys ?? [],
            belowFloor: ms !== null && floor !== null && ms < floor,
            fastFirstKey: firstKey !== null && firstKey < FIRST_KEY_FLOOR_MS,
        };
    });
}

function indexes(match: MatchFile): number[] {
    const set = new Set<number>();
    for (const seat of match.seats) for (const a of seat.answers) set.add(a.idx);
    return [...set].sort((a, b) => a - b);
}

function floorOf(match: MatchFile, template: number): number | null {
    return match.floors[String(template)] ?? null;
}

function sprintLength(match: MatchFile): number {
    const length = match.settings.length as { kind?: string; value?: number; seconds?: number };
    if (length?.kind === "time" && typeof length.seconds === "number") {
        return Math.max(SPRINT_LENGTH, length.seconds);
    }
    if (length?.kind === "target" && typeof length.value === "number") {
        return Math.max(SPRINT_LENGTH, length.value * 2);
    }
    return SPRINT_LENGTH;
}

function sprintReplay(match: MatchFile): ReplayItem[] {
    const templates = Array.isArray(match.settings.templates)
        ? (match.settings.templates as number[])
        : null;
    const stream = sprintStream(match.generator, match.seed, match.band as SprintBand, {
        length: sprintLength(match),
        ...(templates ? { templates } : {}),
    });
    return indexes(match).map((idx) => {
        const q = stream[idx];
        if (!q) throw new Error(`Question ${idx + 1} is past the rebuilt stream`);
        const floor = floorOf(match, q.template);
        return {
            idx,
            template: q.template,
            label: sprintTemplate(q.template).name,
            prompt: questionText(q),
            answer: String(q.answer),
            notes: [],
            floor,
            cells: cellsFor(match, idx, floor),
        };
    });
}

function reachReplay(match: MatchFile): ReplayItem[] {
    let decided = 0;
    let attempt = 0;
    return indexes(match).map((idx) => {
        const puzzle = reachPuzzle(
            match.generator,
            match.seed,
            match.band as ReachBand,
            decided,
            attempt,
        );
        const label = attempt === 0 ? `Round ${decided + 1}` : `Round ${decided + 1}, replayed`;
        const cells = cellsFor(match, idx, null);
        const winners = cells.filter((c) => c.ms !== null).length;
        if (winners === 0 && attempt === 0) attempt = 1;
        else {
            decided++;
            attempt = 0;
        }
        return {
            idx,
            template: match.band,
            label,
            prompt: `${puzzle.tiles.join("  ")}  to  ${puzzle.target}`,
            answer: String(puzzle.target),
            notes: [
                `${puzzle.steps} steps, ${puzzle.solutions} ${puzzle.solutions === 1 ? "solution" : "solutions"}`,
                ...solutionSteps(puzzle.example),
            ],
            floor: null,
            cells,
        };
    });
}

function recallReplay(match: MatchFile): ReplayItem[] {
    const rounds: RecallAnswer[][] = [];
    return indexes(match).map((idx) => {
        const { level, attempt } = recallStanding(match.seats.length, rounds);
        const round = recallRound(
            match.generator,
            match.seed,
            match.band as RecallBand,
            level,
            attempt,
        );
        const floor = floorOf(match, level);
        const cells = cellsFor(match, idx, floor);
        rounds.push(
            cells.map((c) =>
                c.ms !== null ? { correct: true as const, ms: c.ms } : { correct: false as const },
            ),
        );
        return {
            idx,
            template: level,
            label: attempt === 0 ? `Round ${idx + 1}` : `Round ${idx + 1}, replayed`,
            prompt: round.numbers.join("  "),
            answer: String(round.sum),
            notes: [`${round.numbers.length} numbers at ${round.flashMs} ms each`],
            floor,
            cells,
        };
    });
}

/** Rebuilds the match. A generator the console doesn't know returns the error instead. */
export function replay(match: MatchFile): Replay {
    try {
        const items =
            match.mode === "sprint"
                ? sprintReplay(match)
                : match.mode === "reach"
                  ? reachReplay(match)
                  : recallReplay(match);
        return { items, error: null };
    } catch (error) {
        return { items: [], error: error instanceof Error ? error.message : String(error) };
    }
}

export type TimelineMark = {
    seat: number;
    /** Ms after the match started. */
    at: number;
    kind: "answer" | "miss" | "event";
    label: string;
    /** The keystrokes of an answer, as offsets in ms before it was sent. */
    keys: number[];
};

/** Every answer and logged event on one clock, from the R2 log. Empty without a log. */
export function timeline(match: MatchFile): TimelineMark[] {
    const log = match.log;
    if (!log) return [];
    const start =
        log.startAt ??
        Math.min(
            ...log.seats.flatMap((s) => s.played.map((p) => p.at)),
            ...log.events.map((e) => e.at),
        );
    const marks: TimelineMark[] = [];
    for (const seat of log.seats) {
        for (const answer of seat.played) {
            // Keys hold the gaps between keystrokes; the last one lands when the answer is sent.
            const gaps = answer.keys ?? [];
            let offset = 0;
            const keys = [...gaps].reverse().map((gap) => (offset += gap));
            marks.push({
                seat: seat.seat,
                at: answer.at - start,
                kind: answer.ms === null ? "miss" : "answer",
                label: `${answer.idx + 1}`,
                keys,
            });
        }
    }
    for (const event of log.events) {
        marks.push({
            seat: event.seat,
            at: event.at - start,
            kind: "event",
            label:
                event.detail === undefined ? event.kind : `${event.kind}: ${String(event.detail)}`,
            keys: [],
        });
    }
    return marks.sort((a, b) => a.at - b.at);
}
