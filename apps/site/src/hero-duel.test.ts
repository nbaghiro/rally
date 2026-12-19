import { describe, expect, it } from "vitest";

import { clock, QUESTIONS, wrongDigit } from "./hero-duel.ts";

function solve(question: string): number {
    const [a, op, b] = question.split(" ");
    const x = Number(a);
    const y = Number(b);
    if (op === "+") return x + y;
    if (op === "−") return x - y;
    if (op === "×") return x * y;
    if (op === "÷") return x / y;
    throw new Error(`Unknown operator in ${question}`);
}

describe("hero duel", () => {
    it("only types right answers", () => {
        for (const [question, answer] of QUESTIONS) expect(String(solve(question))).toBe(answer);
    });

    it("never presents the right digit as the wrong one", () => {
        for (let digit = 0; digit < 10; digit++) {
            expect(wrongDigit(String(digit))).not.toBe(String(digit));
        }
    });

    it("shows the clock as the duel does", () => {
        expect(clock(52)).toBe("0:52");
        expect(clock(5)).toBe("0:05");
    });
});
