/**
 * Sprint (product.md 2.4): templates, the seeded question stream, a seat's progress through it
 * and the result. Template ids are stored in `answers.template` and never change meaning.
 * A generator version, once released, never changes its output: golden hashes in the tests
 * hold version 1 to that. Changes go into a new version.
 */

import { WRONG_LOCK_MS, isCorrect } from "./keypad.ts";
import { type Finish, orderFinishes, compareFinishes } from "./latency.ts";
import { type SeatResult, placesFromOrder, resultsFromPlaces } from "./outcome.ts";
import { type Random, createRandom } from "./random.ts";

export type Op = "+" | "-" | "×" | "÷";

export type SprintTemplate = {
    id: number;
    /** The internal name used in admin and drills' keys, such as `add 2d+2d carry`. */
    name: string;
    op: Op;
};

export const SPRINT_TEMPLATES: readonly SprintTemplate[] = [
    { id: 1, name: "add 2d+1d", op: "+" },
    { id: 2, name: "add 2d+2d", op: "+" },
    { id: 3, name: "add 2d+1d carry", op: "+" },
    { id: 4, name: "add 2d+2d carry", op: "+" },
    { id: 5, name: "add 3d+2d", op: "+" },
    { id: 6, name: "add 3d+3d", op: "+" },
    { id: 11, name: "sub 2d-1d", op: "-" },
    { id: 12, name: "sub 2d-2d", op: "-" },
    { id: 13, name: "sub 2d-1d borrow", op: "-" },
    { id: 14, name: "sub 2d-2d borrow", op: "-" },
    { id: 15, name: "sub 3d-2d", op: "-" },
    { id: 16, name: "sub 3d-3d", op: "-" },
    { id: 17, name: "sub 4d-3d", op: "-" },
    { id: 18, name: "sub 3d-3d negative", op: "-" },
    { id: 21, name: "mul tables to 10", op: "×" },
    { id: 22, name: "mul tables to 12", op: "×" },
    { id: 23, name: "mul 2d×1d", op: "×" },
    { id: 24, name: "mul 2d×2d to 25", op: "×" },
    { id: 25, name: "square to 25", op: "×" },
    { id: 26, name: "mul 2d×2d", op: "×" },
    { id: 27, name: "mul 3d×1d", op: "×" },
    { id: 28, name: "square to 30", op: "×" },
    { id: 31, name: "div tables to 10", op: "÷" },
    { id: 32, name: "div 2d÷1d exact", op: "÷" },
    { id: 33, name: "div 3d÷1d exact", op: "÷" },
    { id: 34, name: "div 4d÷1d exact", op: "÷" },
    { id: 35, name: "div 4d÷2d exact", op: "÷" },
];

export function sprintTemplate(id: number): SprintTemplate {
    const template = SPRINT_TEMPLATES.find((t) => t.id === id);
    if (!template) throw new Error(`Unknown Sprint template ${id}`);
    return template;
}

/** Sprint bands: below 1000, 1000 to 1399, 1400 to 1799, 1800 and up. */
export type SprintBand = 0 | 1 | 2 | 3;

export function sprintBand(rating: number): SprintBand {
    if (rating < 1000) return 0;
    if (rating < 1400) return 1;
    if (rating < 1800) return 2;
    return 3;
}

/** The band for a duel comes from the mean of the players' ratings. */
export function sprintBandFor(ratings: readonly number[]): SprintBand {
    if (ratings.length === 0) throw new Error("A band needs at least one rating");
    return sprintBand(ratings.reduce((sum, r) => sum + r, 0) / ratings.length);
}

export type Question = {
    index: number;
    template: number;
    op: Op;
    a: number;
    b: number;
    answer: number;
};

const DISPLAY_OP: Record<Op, string> = { "+": "+", "-": "−", "×": "×", "÷": "÷" };

/** The question as shown, with a true minus sign, such as `47 × 6`. */
export function questionText(q: Pick<Question, "a" | "b" | "op">): string {
    return `${q.a} ${DISPLAY_OP[q.op]} ${q.b}`;
}

export function needsMinus(questions: readonly Question[]): boolean {
    return questions.some((q) => q.answer < 0);
}

export const SPRINT_LENGTH = 40;
export const WARM_UP = 4;

export type SprintOptions = {
    /** Room setting for custom question types: only these templates, from any band. */
    templates?: readonly number[];
    length?: number;
};

type Draw = (r: Random) => [number, number];
type BandMix = Partial<Record<Op, Record<number, number>>>;

/** Version 1. Frozen: its golden hashes are committed in `sprint.test.ts`. */
const V1_DRAWS: Record<number, Draw> = {
    1: (r) => {
        const units = r.int(0, 7);
        return [r.int(1, 9) * 10 + units, r.int(2, 9 - units)];
    },
    2: (r) => {
        const ta = r.int(1, 8);
        const ua = r.int(0, 9);
        return [ta * 10 + ua, r.int(1, 9 - ta) * 10 + r.int(0, 9 - ua)];
    },
    3: (r) => {
        const units = r.int(1, 9);
        return [r.int(1, 9) * 10 + units, r.int(Math.max(2, 10 - units), 9)];
    },
    4: (r) => {
        const ua = r.int(1, 9);
        return [r.int(1, 9) * 10 + ua, r.int(1, 9) * 10 + r.int(10 - ua, 9)];
    },
    5: (r) => [r.int(100, 999), r.int(10, 99)],
    6: (r) => [r.int(100, 999), r.int(100, 999)],
    11: (r) => {
        const units = r.int(2, 9);
        return [r.int(1, 9) * 10 + units, r.int(2, units)];
    },
    12: (r) => {
        const ta = r.int(2, 9);
        const ua = r.int(0, 9);
        return [ta * 10 + ua, r.int(1, ta - 1) * 10 + r.int(0, ua)];
    },
    13: (r) => {
        const units = r.int(0, 8);
        return [r.int(1, 9) * 10 + units, r.int(Math.max(2, units + 1), 9)];
    },
    14: (r) => {
        const ta = r.int(2, 9);
        const ua = r.int(0, 8);
        return [ta * 10 + ua, r.int(1, ta - 1) * 10 + r.int(ua + 1, 9)];
    },
    15: (r) => [r.int(100, 999), r.int(10, 99)],
    16: (r) => {
        const x = r.int(101, 999);
        return [x, r.int(100, x - 1)];
    },
    17: (r) => [r.int(1000, 9999), r.int(100, 999)],
    18: (r) => {
        const x = r.int(100, 998);
        return [x, r.int(x + 1, 999)];
    },
    21: (r) => [r.int(2, 10), r.int(2, 10)],
    22: (r) => [r.int(3, 12), r.int(3, 12)],
    23: (r) => [r.int(11, 99), r.int(2, 9)],
    24: (r) => [r.int(11, 25), r.int(11, 25)],
    25: (r) => {
        const n = r.int(11, 25);
        return [n, n];
    },
    26: (r) => [r.int(11, 99), r.int(11, 99)],
    27: (r) => [r.int(100, 999), r.int(2, 9)],
    28: (r) => {
        const n = r.int(11, 30);
        return [n, n];
    },
    31: (r) => divide(r.int(2, 10), r.int(2, 10)),
    32: (r) => quotientIn(r, r.int(2, 9), 10, 99),
    33: (r) => quotientIn(r, r.int(2, 9), 100, 999),
    34: (r) => quotientIn(r, r.int(2, 9), 1000, 9999),
    35: (r) => quotientIn(r, r.int(11, 99), 1000, 9999),
};

function divide(divisor: number, quotient: number): [number, number] {
    return [divisor * quotient, divisor];
}

/** An exact division whose dividend has the given range and whose quotient is at least 2. */
function quotientIn(r: Random, divisor: number, low: number, high: number): [number, number] {
    const quotient = r.int(Math.max(2, Math.ceil(low / divisor)), Math.floor(high / divisor));
    return divide(divisor, quotient);
}

const V1_OP_WEIGHTS: readonly [Op, number][] = [
    ["+", 30],
    ["-", 25],
    ["×", 25],
    ["÷", 20],
];

const V1_BANDS: Record<SprintBand, BandMix> = {
    0: { "+": { 1: 2, 2: 2, 3: 1 }, "-": { 11: 2, 12: 2, 13: 1 }, "×": { 21: 1 }, "÷": { 31: 1 } },
    1: { "+": { 4: 1, 5: 1 }, "-": { 14: 1, 15: 1 }, "×": { 22: 1, 23: 1 }, "÷": { 32: 1, 33: 1 } },
    2: {
        "+": { 6: 1 },
        "-": { 16: 1 },
        "×": { 23: 1, 24: 1, 25: 1 },
        "÷": { 33: 1, 34: 1 },
    },
    3: {
        "+": { 6: 1 },
        "-": { 16: 1, 17: 1, 18: 1 },
        "×": { 26: 1, 27: 1, 28: 1 },
        "÷": { 35: 1 },
    },
};

function customMix(templates: readonly number[]): BandMix {
    const mix: BandMix = {};
    for (const id of templates) {
        const { op } = sprintTemplate(id);
        if (!V1_DRAWS[id]) throw new Error(`Template ${id} has no version 1 draw`);
        mix[op] = { ...mix[op], [id]: 1 };
    }
    return mix;
}

function answerOf(op: Op, a: number, b: number): number {
    if (op === "+") return a + b;
    if (op === "-") return a - b;
    if (op === "×") return a * b;
    return a / b;
}

function questionKey(op: Op, a: number, b: number): string {
    const commutes = op === "+" || op === "×";
    return commutes && b < a ? `${op}${b},${a}` : `${op}${a},${b}`;
}

function drawFrom(r: Random, mix: BandMix, index: number): Question {
    const ops = V1_OP_WEIGHTS.filter(([op]) => mix[op] !== undefined);
    const [op] = ops[r.weighted(ops.map(([, w]) => w))] as [Op, number];
    const entries = Object.entries(mix[op] ?? {});
    const [id] = entries[r.weighted(entries.map(([, w]) => w))] as [string, number];
    const template = Number(id);
    const draw = V1_DRAWS[template] as Draw;
    const [a, b] = draw(r);
    return { index, template, op, a, b, answer: answerOf(op, a, b) };
}

const MAX_TRIES = 60;

function sprintV1(seed: number, band: SprintBand, options: SprintOptions): Question[] {
    const r = createRandom(seed);
    const length = options.length ?? SPRINT_LENGTH;
    const custom = options.templates && options.templates.length > 0;
    const main = custom ? customMix(options.templates ?? []) : V1_BANDS[band];
    const warm = custom ? main : V1_BANDS[Math.max(0, band - 1) as SprintBand];
    const seen = new Set<string>();
    const questions: Question[] = [];
    for (let index = 0; index < length; index++) {
        const mix = index < WARM_UP ? warm : main;
        let q = drawFrom(r, mix, index);
        for (let tries = 1; seen.has(questionKey(q.op, q.a, q.b)); tries++) {
            // A custom set can be small enough to run out; then only an immediate repeat is avoided.
            const prev = questions[index - 1];
            const prevKey = prev !== undefined && questionKey(prev.op, prev.a, prev.b);
            if (tries >= MAX_TRIES && prevKey !== questionKey(q.op, q.a, q.b)) break;
            q = drawFrom(r, mix, index);
        }
        seen.add(questionKey(q.op, q.a, q.b));
        questions.push(q);
    }
    return questions;
}

type SprintGenerator = (seed: number, band: SprintBand, options: SprintOptions) => Question[];

const SPRINT_GENERATORS: Record<number, SprintGenerator> = { 1: sprintV1 };

/** The version new matches use. Old versions stay available for replays and ghosts. */
export const SPRINT_VERSION = 1;

export function sprintVersions(): number[] {
    return Object.keys(SPRINT_GENERATORS).map(Number);
}

export function sprintStream(
    version: number,
    seed: number,
    band: SprintBand,
    options: SprintOptions = {},
): Question[] {
    const generator = SPRINT_GENERATORS[version];
    if (!generator) throw new Error(`Unknown Sprint generator version ${version}`);
    return generator(seed, band, options);
}

export type SprintRules = {
    /** First to this many correct wins; null for a timed room with no target. */
    target: number | null;
    durationMs: number;
};

export const SPRINT_RULES: SprintRules = { target: 20, durationMs: 90_000 };

/** After this many wrong answers on one question it is missed and the answer shown. */
export const WRONGS_TO_MISS = 3;

export type SprintSeat = {
    /** Index of the question the seat is on. */
    index: number;
    score: number;
    /** Wrong attempts on the current question. */
    wrong: number;
    lockedUntil: number;
    combo: number;
    bestCombo: number;
    /** Server ms when the seat reached its current score; null on zero. */
    scoredAt: number | null;
};

export const NEW_SPRINT_SEAT: SprintSeat = {
    index: 0,
    score: 0,
    wrong: 0,
    lockedUntil: 0,
    combo: 0,
    bestCombo: 0,
    scoredAt: null,
};

export type SprintAnswer = {
    seat: SprintSeat;
    outcome: "correct" | "wrong" | "missed" | "locked" | "stale";
};

/**
 * The server's handling of one submitted answer at server time `now`. A wrong answer locks the
 * seat for a second; the third on one question misses it, shows the answer for that second and
 * moves on. Answers for a question other than the current one are stale and ignored.
 */
export function sprintAnswer(
    seat: SprintSeat,
    stream: readonly Question[],
    questionIndex: number,
    value: number,
    now: number,
): SprintAnswer {
    const question = stream[seat.index];
    if (!question || questionIndex !== seat.index) return { seat, outcome: "stale" };
    if (now < seat.lockedUntil) return { seat, outcome: "locked" };
    if (isCorrect(value, question.answer)) {
        const combo = seat.combo + 1;
        return {
            seat: {
                index: seat.index + 1,
                score: seat.score + 1,
                wrong: 0,
                lockedUntil: 0,
                combo,
                bestCombo: Math.max(seat.bestCombo, combo),
                scoredAt: now,
            },
            outcome: "correct",
        };
    }
    const wrong = seat.wrong + 1;
    const lockedUntil = now + WRONG_LOCK_MS;
    if (wrong >= WRONGS_TO_MISS) {
        return {
            seat: { ...seat, index: seat.index + 1, wrong: 0, lockedUntil, combo: 0 },
            outcome: "missed",
        };
    }
    return { seat: { ...seat, wrong, lockedUntil, combo: 0 }, outcome: "wrong" };
}

/** Whether the match is over: someone reached the target, or the clock ran out. */
export function sprintOver(
    seats: readonly Pick<SprintSeat, "score">[],
    elapsedMs: number,
    rules: SprintRules = SPRINT_RULES,
): boolean {
    if (elapsedMs >= rules.durationMs) return true;
    return rules.target !== null && seats.some((s) => s.score >= (rules.target as number));
}

export type SprintStanding = {
    score: number;
    scoredAt: number | null;
    /** Present when the seat reached the target, for the latency rule. */
    finish?: Finish;
};

/**
 * Places and two-seat results. Seats that reached the target come first, ordered by the latency
 * rule. The rest rank by score, then by who reached that score first. Two seats on zero draw.
 */
export function sprintResult(
    seats: readonly SprintStanding[],
    rules: SprintRules = SPRINT_RULES,
): { places: number[]; results: SeatResult[] } {
    const target = rules.target;
    const finished = seats
        .map((s, i) => ({ s, i }))
        .filter(({ s }) => target !== null && s.score >= target && s.finish !== undefined);
    const finishedOrder = orderFinishes(finished.map(({ s }) => s.finish as Finish)).map(
        (k) => (finished[k] as { i: number }).i,
    );
    const rest = seats
        .map((_, i) => i)
        .filter((i) => !finishedOrder.includes(i))
        .sort((i, j) => compareStanding(seats[i] as SprintStanding, seats[j] as SprintStanding));
    const order = [...finishedOrder, ...rest];
    const places = placesFromOrder(order, (a, b) => {
        const sa = seats[a] as SprintStanding;
        const sb = seats[b] as SprintStanding;
        if (sa.finish && sb.finish && finishedOrder.includes(a) && finishedOrder.includes(b)) {
            return compareFinishes(sa.finish, sb.finish) === 0;
        }
        if (finishedOrder.includes(a) !== finishedOrder.includes(b)) return false;
        return compareStanding(sa, sb) === 0;
    });
    return { places, results: resultsFromPlaces(places) };
}

function compareStanding(a: SprintStanding, b: SprintStanding): number {
    if (a.score !== b.score) return b.score - a.score;
    if (a.score === 0) return 0;
    return (a.scoredAt ?? Infinity) - (b.scoredAt ?? Infinity);
}

/** The score of a seat from its stored `answers` rows: questions with a correct time. */
export function sprintScore(rows: readonly { ms: number | null }[]): number {
    return rows.filter((row) => row.ms !== null).length;
}
