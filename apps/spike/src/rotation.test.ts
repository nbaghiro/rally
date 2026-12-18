import { describe, expect, it } from "vitest";

import { rotationCheck } from "./rotation.ts";

describe("rotationCheck", () => {
    it("follows a key rotation and refuses what it should", async () => {
        const rotation = await rotationCheck();
        for (const step of rotation.steps) expect(step.ok, step.name).toBe(step.expected);
        expect(rotation.steps.map((step) => step.fetches)).toEqual([1, 0, 0, 0, 1, 0, 0, 1, 1]);
    });
});
