import { describe, expect, it } from "vitest";

import { summarise } from "./spike-hibernation.ts";
import type { DuelRun } from "./spike-bots.ts";

const run = (constructionsAtEnd: number, ok = true): DuelRun => ({
    id: "d",
    variant: "alarm",
    ok,
    error: null,
    reason: "finished",
    constructionsAtStart: 1,
    constructionsAtEnd,
    colo: "local",
    objectColo: "local",
    durationMs: 1000,
    answerRtts: [1, 2, 3, 4],
    wakeRtts: [9],
    pingRtts: [],
});

describe("summarise", () => {
    it("counts evicted objects by their constructions", () => {
        const summary = summarise("alarm", 12_000, [run(1), run(2), run(3, false)]);
        expect(summary).toMatchObject({ duels: 3, finished: 2, evicted: 2, wakeP50Ms: 9 });
        expect(summary.answerP50Ms).toBe(3);
    });
});
