import { describe, expect, it } from "vitest";

import { isMode, MODES } from "./modes.ts";

describe("modes", () => {
    it("lists Sprint, Reach and Recall", () => {
        expect(MODES).toEqual(["sprint", "reach", "recall"]);
    });

    it("recognises only those", () => {
        expect(isMode("reach")).toBe(true);
        expect(isMode("estimate")).toBe(false);
    });
});
