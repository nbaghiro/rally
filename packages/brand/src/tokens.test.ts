import { describe, expect, it } from "vitest";

import { markSvg } from "./mark.ts";
import { COLOR, FONT_FILES, PALETTES } from "./tokens.ts";

/** WCAG relative luminance contrast between two hex colours. */
function contrast(a: string, b: string): number {
    const lum = (hex: string) => {
        const [r, g, bl] = [1, 3, 5].map((i) => {
            const c = parseInt(hex.slice(i, i + 2), 16) / 255;
            return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        }) as [number, number, number];
        return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    };
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
    return (hi + 0.05) / (lo + 0.05);
}

describe("tokens", () => {
    it("keeps you and them apart in lightness in both palettes", () => {
        for (const palette of Object.values(PALETTES)) {
            expect(contrast(palette.you, COLOR.ink)).toBeGreaterThan(2.5);
        }
    });

    it("keeps white large type readable on you", () => {
        for (const palette of Object.values(PALETTES)) {
            expect(contrast(palette.you, COLOR.white)).toBeGreaterThanOrEqual(3);
        }
    });

    it("keeps small text at WCAG AA where the site and app use it", () => {
        expect(contrast(COLOR.muted, COLOR.white)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(COLOR.muted, COLOR.wash)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(COLOR.signalText, COLOR.white)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(COLOR.signalText, COLOR.wash)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(COLOR.white, COLOR.signalStrong)).toBeGreaterThanOrEqual(4.5);
    });

    it("lists every embedded font once", () => {
        expect(new Set(FONT_FILES).size).toBe(12);
    });

    it("draws the mark with both plates", () => {
        const svg = markSvg({ them: COLOR.ink, you: COLOR.signal });
        expect(svg).toContain(COLOR.ink);
        expect(svg).toContain(COLOR.signal);
        expect(svg).toContain('viewBox="0 0 34 24"');
    });
});
