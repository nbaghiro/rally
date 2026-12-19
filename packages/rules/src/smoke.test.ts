import { describe, expect, it } from "vitest";

import { smoke } from "./smoke.ts";
import expected from "./smoke.json" with { type: "json" };

// The same comparison runs in workerd (apps/worker) and under the app's Jest preset (apps/app).
describe("rules smoke run on Node", () => {
    it("matches the committed output", () => {
        expect(JSON.parse(JSON.stringify(smoke()))).toEqual(expected);
    });

    it("is the same on a second run", () => {
        expect(smoke()).toEqual(smoke());
    });
});
