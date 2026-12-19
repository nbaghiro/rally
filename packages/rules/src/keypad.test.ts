import { describe, expect, it } from "vitest";

import {
    EMPTY_KEYPAD,
    type Key,
    type KeypadState,
    WRONG_LOCK_MS,
    checkTyped,
    isCorrect,
    keyFromHardware,
    pressKey,
} from "./keypad.ts";

function typeAll(keys: Key[], answer: number, allowMinus = false, now = 0) {
    let state: KeypadState = EMPTY_KEYPAD;
    const results: (string | null)[] = [];
    for (const key of keys) {
        const press = pressKey(state, key, answer, now, allowMinus);
        state = press.state;
        results.push(press.result);
    }
    return { state, results };
}

describe("answer checker", () => {
    it("is correct as soon as the digits match", () => {
        expect(checkTyped("28", 282)).toBe("typing");
        expect(checkTyped("282", 282)).toBe("correct");
        expect(checkTyped("-349", -349)).toBe("correct");
    });

    it("is wrong once it has as many digits as the answer", () => {
        expect(checkTyped("4", 47)).toBe("typing");
        expect(checkTyped("48", 47)).toBe("wrong");
        expect(checkTyped("0", 7)).toBe("wrong");
        expect(checkTyped("349", -349)).toBe("wrong");
        expect(checkTyped("-34", 34)).toBe("wrong");
    });

    it("treats an empty entry or a lone minus as still typing", () => {
        expect(checkTyped("", 5)).toBe("typing");
        expect(checkTyped("-", -5)).toBe("typing");
    });

    it("re-checks submitted values on the server", () => {
        expect(isCorrect(42, 42)).toBe(true);
        expect(isCorrect(42.5, 42)).toBe(false);
    });
});

describe("keypad", () => {
    it("submits on the digit that makes it right, with no enter key", () => {
        const { results, state } = typeAll(["2", "8", "2"], 282);
        expect(results).toEqual([null, null, "correct"]);
        expect(state.typed).toBe("");
    });

    it("lets backspace fix a digit before the entry is complete", () => {
        const { results } = typeAll(["2", "9", "backspace", "8", "2"], 282);
        expect(results.at(-1)).toBe("correct");
    });

    it("clears and locks for one second on a wrong entry", () => {
        const wrong = pressKey({ typed: "4", lockedUntil: 0 }, "8", 47, 1000, false);
        expect(wrong.result).toBe("wrong");
        expect(wrong.value).toBe(48);
        expect(wrong.state).toEqual({ typed: "", lockedUntil: 1000 + WRONG_LOCK_MS });
        expect(pressKey(wrong.state, "4", 47, 1999, false).state).toBe(wrong.state);
        expect(pressKey(wrong.state, "4", 47, 2000, false).state.typed).toBe("4");
    });

    it("accepts minus only first and only where negatives occur", () => {
        expect(typeAll(["minus", "5"], -5, true).results).toEqual([null, "correct"]);
        expect(typeAll(["minus"], 5, false).state.typed).toBe("");
        expect(typeAll(["3", "minus"], -35, true).state.typed).toBe("3");
    });

    it("maps hardware keys and ignores everything else", () => {
        expect(keyFromHardware("7")).toBe("7");
        expect(keyFromHardware("-")).toBe("minus");
        expect(keyFromHardware("Backspace")).toBe("backspace");
        expect(keyFromHardware("Enter")).toBeNull();
        expect(keyFromHardware("12")).toBeNull();
    });
});
