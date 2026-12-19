import { describe, expect, it } from "vitest";

import { SAMPLE_RATE, SOUND_NAMES, samples, wav } from "./sounds.ts";

describe("sounds", () => {
    it("stays short and never clips", () => {
        for (const name of SOUND_NAMES) {
            const data = samples(name);
            expect(data.length / SAMPLE_RATE).toBeLessThan(0.5);
            expect(Math.max(...data.map(Math.abs))).toBeLessThanOrEqual(1);
            expect(Math.max(...data.map(Math.abs))).toBeGreaterThan(0.05);
        }
    });

    it("writes a valid WAV header", () => {
        const file = wav("correct");
        const view = new DataView(file.buffer);
        expect(String.fromCharCode(...file.slice(0, 4))).toBe("RIFF");
        expect(String.fromCharCode(...file.slice(8, 12))).toBe("WAVE");
        expect(view.getUint32(24, true)).toBe(SAMPLE_RATE);
        expect(view.getUint32(40, true)).toBe(file.length - 44);
    });
});
