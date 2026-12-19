/**
 * Per-match fair-play scoring (product.md 5.4). `Duel` runs it on each seat when a match ends and
 * stores the score on `seats.suspicion`; the nightly job sums recent scores into holds. A score
 * is a weighted mix of signals, each scaled from 0 (normal) to 1 (strongly suspicious).
 */

/** Stored with scores so a later model change can be told apart. */
export const SUSPICION_MODEL = 1;

/** First keystrokes sooner than this after a question appears are implausible. */
export const FIRST_KEY_FLOOR_MS = 150;

/** Answers below the human floor that a match can have before they count. */
const FLOOR_ALLOWANCE = 2;

export type SuspicionAnswer = {
    template: number;
    /** Server time from shown to correct. */
    ms: number;
    /** The client's reported elapsed time for the same answer. */
    clientMs?: number;
    /** Time from the question appearing to the first key. */
    firstKeyMs?: number;
    /** Gaps between keystrokes within the answer. */
    keyIntervals?: readonly number[];
};

export type TemplateHistory = { median: number; spread: number; count: number };

export type SuspicionInput = {
    answers: readonly SuspicionAnswer[];
    /** Human floor per template, the `floors` view. */
    floors: ReadonlyMap<number, number>;
    /** The player's recent median and spread per template, from rated duels. */
    history: ReadonlyMap<number, TemplateHistory>;
    rttMs: number;
    /** False on the web and when App Attest or Play Integrity fails: thresholds get stricter. */
    attested: boolean;
};

export type Signals = {
    belowFloor: number;
    fastFirstKeys: number;
    /** Coefficient of variation of the keystroke gaps; null with too few. */
    rhythm: number | null;
    /** Hard-to-easy answer time ratio against the floors' ratio; null without both kinds. */
    flatness: number | null;
    /** Weighted z-score of this match's speed against the player's history; null without one. */
    jump: number | null;
    /** Server time minus client time, summed over answers, in ms. */
    clockGap: number | null;
};

export type Suspicion = { score: number; signals: Signals; parts: Record<keyof Signals, number> };

const WEIGHTS: Record<keyof Signals, number> = {
    belowFloor: 0.3,
    fastFirstKeys: 0.15,
    rhythm: 0.2,
    flatness: 0.1,
    jump: 0.15,
    clockGap: 0.1,
};

const UNATTESTED = 1.25;

function clamp(x: number): number {
    return Math.min(1, Math.max(0, x));
}

function median(values: readonly number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    if (sorted.length === 0) return NaN;
    return sorted.length % 2
        ? (sorted[mid] as number)
        : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

function mean(values: readonly number[]): number {
    return values.reduce((s, v) => s + v, 0) / values.length;
}

export function scoreSuspicion(input: SuspicionInput): Suspicion {
    const { answers, floors, history } = input;

    const belowFloor = answers.filter((a) => {
        const floor = floors.get(a.template);
        return floor !== undefined && a.ms < floor;
    }).length;
    const floorShare = answers.length >= 10 ? belowFloor / answers.length : 0;
    const floorPart = Math.max(
        clamp((belowFloor - FLOOR_ALLOWANCE) / 4),
        floorShare >= 0.5 ? 1 : 0,
    );

    const fastFirstKeys = answers.filter(
        (a) => a.firstKeyMs !== undefined && a.firstKeyMs < FIRST_KEY_FLOOR_MS,
    ).length;
    const firstKeyPart = clamp((fastFirstKeys - 1) / 3);

    const gaps = answers.flatMap((a) => a.keyIntervals ?? []);
    let rhythm: number | null = null;
    let rhythmPart = 0;
    if (gaps.length >= 15) {
        const m = mean(gaps);
        const sd = Math.sqrt(mean(gaps.map((g) => (g - m) ** 2)));
        rhythm = m > 0 ? sd / m : 0;
        rhythmPart = clamp((0.25 - rhythm) / 0.15);
    }

    let flatness: number | null = null;
    let flatPart = 0;
    const floored = answers.filter((a) => floors.has(a.template));
    if (floored.length >= 8) {
        const floorOf = (a: SuspicionAnswer) => floors.get(a.template) as number;
        const split = median(floored.map(floorOf));
        const easy = floored.filter((a) => floorOf(a) <= split);
        const hard = floored.filter((a) => floorOf(a) > split);
        if (easy.length >= 4 && hard.length >= 4) {
            const expected = mean(hard.map(floorOf)) / mean(easy.map(floorOf));
            if (expected >= 1.5) {
                flatness = median(hard.map((a) => a.ms)) / median(easy.map((a) => a.ms));
                flatPart = clamp((expected - flatness) / (expected - 1));
            }
        }
    }

    let jump: number | null = null;
    let jumpPart = 0;
    let weight = 0;
    let weighted = 0;
    const byTemplate = new Map<number, number[]>();
    for (const a of answers)
        byTemplate.set(a.template, [...(byTemplate.get(a.template) ?? []), a.ms]);
    for (const [template, times] of byTemplate) {
        const past = history.get(template);
        if (!past || past.count < 10 || times.length < 2) continue;
        const spread = Math.max(past.spread, past.median * 0.1);
        weighted += ((past.median - median(times)) / spread) * times.length;
        weight += times.length;
    }
    if (weight > 0) {
        jump = weighted / weight;
        jumpPart = clamp((jump - 2) / 3);
    }

    let clockGap: number | null = null;
    let clockPart = 0;
    const timed = answers.filter((a) => a.clientMs !== undefined);
    if (timed.length > 0) {
        clockGap = timed.reduce((s, a) => s + a.ms - (a.clientMs as number), 0);
        const allowed = timed.length * (input.rttMs + 50);
        clockPart = clamp((Math.abs(clockGap) - allowed) / allowed);
    }

    const parts: Record<keyof Signals, number> = {
        belowFloor: floorPart,
        fastFirstKeys: firstKeyPart,
        rhythm: rhythmPart,
        flatness: flatPart,
        jump: jumpPart,
        clockGap: clockPart,
    };
    const raw = (Object.keys(WEIGHTS) as (keyof Signals)[]).reduce(
        (s, k) => s + WEIGHTS[k] * parts[k],
        0,
    );
    const score = clamp(raw * (input.attested ? 1 : UNATTESTED));
    return {
        score: Math.round(score * 1000) / 1000,
        signals: { belowFloor, fastFirstKeys, rhythm, flatness, jump, clockGap },
        parts,
    };
}

/** Scores at or under this are noise and don't add up toward a hold. */
export const HOLD_NOISE = 0.2;
/** The sum of recent scores above the noise that puts a player on a fair-play hold. */
export const HOLD_THRESHOLD = 2;

/** The nightly check over a player's recent match scores. */
export function holdDue(recentScores: readonly number[]): boolean {
    const sum = recentScores.filter((s) => s > HOLD_NOISE).reduce((a, b) => a + b, 0);
    return sum >= HOLD_THRESHOLD;
}
