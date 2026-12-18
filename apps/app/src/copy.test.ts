import { describe, expect, it } from "vitest";

import { copy } from "./copy.ts";

function strings(value: unknown): string[] {
    if (typeof value === "string") return [value];
    if (value && typeof value === "object") return Object.values(value).flatMap(strings);
    return [];
}

const all = strings(copy);

describe("copy", () => {
    it("has no em dashes", () => {
        expect(all.filter((line) => line.includes("—"))).toEqual([]);
    });

    it("has no draft or placeholder wording", () => {
        const draft = /lorem|ipsum|placeholder|todo|tbd|coming soon|\bxxx\b|\bfixme\b/i;
        expect(all.filter((line) => draft.test(line))).toEqual([]);
    });

    it("never names Matiks", () => {
        expect(all.filter((line) => /matiks/i.test(line))).toEqual([]);
    });
});
