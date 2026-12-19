/**
 * The answer checker and the keypad (product.md 2.3). There is no enter key: an answer submits
 * the moment it is right, and is wrong once it has as many digits as the answer without matching.
 */

/** A wrong answer clears the field and locks the keypad for this long. */
export const WRONG_LOCK_MS = 1000;

/** The longest entry the field accepts, sign excluded. */
export const MAX_DIGITS = 7;

export type Key = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "minus" | "backspace";

export type Check = "typing" | "correct" | "wrong";

export function digitCount(answer: number): number {
    return String(Math.abs(Math.trunc(answer))).length;
}

/** Whether a typed entry is complete and right, complete and wrong, or still being typed. */
export function checkTyped(typed: string, answer: number): Check {
    const negative = typed.startsWith("-");
    const digits = negative ? typed.slice(1) : typed;
    if (digits.length === 0) return "typing";
    const value = Number(digits) * (negative ? -1 : 1);
    if (value === answer && digits.length === digitCount(answer)) return "correct";
    return digits.length >= digitCount(answer) ? "wrong" : "typing";
}

/** The server's re-check of a submitted value. */
export function isCorrect(value: number, answer: number): boolean {
    return Number.isInteger(value) && value === answer;
}

export type KeypadState = {
    typed: string;
    /** Server-clock ms until which keys are ignored; 0 when unlocked. */
    lockedUntil: number;
};

export type Press = {
    state: KeypadState;
    /** Set when the press completed an entry: submit it on "correct", lock on "wrong". */
    result: "correct" | "wrong" | null;
    /** The value to submit when `result` is set. */
    value: number | null;
};

export const EMPTY_KEYPAD: KeypadState = { typed: "", lockedUntil: 0 };

/**
 * Applies one key at time `now`. Minus is accepted only as the first key and only when the
 * question can have a negative answer. A completed wrong entry clears the field and locks it.
 */
export function pressKey(
    state: KeypadState,
    key: Key,
    answer: number,
    now: number,
    allowMinus: boolean,
): Press {
    const unchanged: Press = { state, result: null, value: null };
    if (now < state.lockedUntil) return unchanged;
    if (key === "backspace") {
        return { state: { ...state, typed: state.typed.slice(0, -1) }, result: null, value: null };
    }
    if (key === "minus") {
        if (!allowMinus || state.typed.length > 0) return unchanged;
        return { state: { ...state, typed: "-" }, result: null, value: null };
    }
    const digits = state.typed.replace("-", "");
    if (digits.length >= MAX_DIGITS) return unchanged;
    const typed = state.typed + key;
    const check = checkTyped(typed, answer);
    if (check === "typing") return { state: { ...state, typed }, result: null, value: null };
    const value = Number(typed);
    if (check === "correct")
        return { state: { typed: "", lockedUntil: 0 }, result: "correct", value };
    return { state: { typed: "", lockedUntil: now + WRONG_LOCK_MS }, result: "wrong", value };
}

/** Maps a hardware key (web, iPad) to a keypad key; anything else, paste included, is ignored. */
export function keyFromHardware(key: string): Key | null {
    if (/^[0-9]$/.test(key)) return key as Key;
    if (key === "-" || key === "Subtract") return "minus";
    if (key === "Backspace" || key === "Delete") return "backspace";
    return null;
}
