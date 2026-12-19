import { describe, expect, it } from "vitest";

import { type SuspicionAnswer, type SuspicionInput, holdDue, scoreSuspicion } from "./suspicion.ts";

// Templates 21 (tables) and 26 (2d × 2d), with human floors of 600 ms and 1800 ms.
const floors = new Map([
    [21, 600],
    [26, 1800],
]);
const history = new Map([
    [21, { median: 1400, spread: 300, count: 40 }],
    [26, { median: 4200, spread: 900, count: 30 }],
]);

function human(i: number): SuspicionAnswer {
    const hard = i % 2 === 1;
    const ms = hard ? 3800 + ((i * 397) % 1200) : 1200 + ((i * 211) % 500);
    return {
        template: hard ? 26 : 21,
        ms,
        clientMs: ms - 60,
        firstKeyMs: 350 + ((i * 53) % 400),
        keyIntervals: [140 + ((i * 71) % 160), 260 + ((i * 37) % 220)],
    };
}

function bot(i: number): SuspicionAnswer {
    return {
        template: i % 2 === 1 ? 26 : 21,
        ms: 420,
        clientMs: 360,
        firstKeyMs: 90,
        keyIntervals: [80, 81],
    };
}

function input(answers: SuspicionAnswer[], attested = true): SuspicionInput {
    return { answers, floors, history, rttMs: 60, attested };
}

describe("suspicion", () => {
    it("scores an ordinary human match near zero", () => {
        const { score, signals } = scoreSuspicion(
            input(Array.from({ length: 20 }, (_, i) => human(i))),
        );
        expect(score).toBeLessThan(0.1);
        expect(signals.belowFloor).toBe(0);
    });

    it("scores a solver near the top", () => {
        const { score, signals } = scoreSuspicion(
            input(Array.from({ length: 20 }, (_, i) => bot(i))),
        );
        expect(score).toBeGreaterThan(0.8);
        expect(signals.belowFloor).toBe(20);
        expect(signals.fastFirstKeys).toBe(20);
        expect(signals.rhythm).toBeLessThan(0.05);
        expect(signals.flatness).toBeCloseTo(1, 5);
    });

    it("lets one or two answers under the floor pass", () => {
        const answers = Array.from({ length: 20 }, (_, i) => human(i));
        answers[0] = { ...answers[0]!, ms: 500 };
        answers[2] = { ...answers[2]!, ms: 550 };
        const { parts, signals } = scoreSuspicion(input(answers));
        expect(signals.belowFloor).toBe(2);
        expect(parts.belowFloor).toBe(0);
    });

    it("raises the score as answers under the floor add up", () => {
        const answers = Array.from({ length: 20 }, (_, i) => human(i));
        for (const i of [0, 2, 4, 6, 8, 10]) answers[i] = { ...answers[i]!, ms: 500 };
        expect(scoreSuspicion(input(answers)).parts.belowFloor).toBe(1);
    });

    it("flags a performance jump against the player's history", () => {
        const answers = Array.from({ length: 20 }, (_, i) => {
            const h = human(i);
            const ms = h.template === 21 ? 650 : 1900;
            return {
                template: h.template,
                ms,
                firstKeyMs: 400,
                keyIntervals: h.keyIntervals ?? [],
            };
        });
        const { parts, signals } = scoreSuspicion(input(answers));
        expect(signals.jump).toBeGreaterThan(2);
        expect(parts.jump).toBeGreaterThan(0);
        expect(parts.belowFloor).toBe(0);
    });

    it("flags client times that disagree with the server's", () => {
        const answers = Array.from({ length: 10 }, (_, i) => ({
            ...human(i),
            clientMs: human(i).ms - 900,
        }));
        expect(scoreSuspicion(input(answers)).parts.clockGap).toBeGreaterThan(0.5);
    });

    it("is stricter without device attestation", () => {
        const answers = Array.from({ length: 20 }, (_, i) => ({
            ...human(i),
            firstKeyMs: i < 4 ? 100 : 400,
        }));
        const attested = scoreSuspicion(input(answers, true)).score;
        const web = scoreSuspicion(input(answers, false)).score;
        expect(web).toBeGreaterThan(attested);
    });

    it("handles a match with no answers", () => {
        expect(scoreSuspicion(input([])).score).toBe(0);
    });

    it("puts a player on hold once recent scores add up, ignoring noise", () => {
        expect(holdDue([0.15, 0.2, 0.1, 0.18, 0.19, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2])).toBe(
            false,
        );
        expect(holdDue([0.9, 0.7, 0.5])).toBe(true);
        expect(holdDue([0.9])).toBe(false);
    });
});
