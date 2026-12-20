import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");

function files(dir: string, ext: RegExp): string[] {
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { recursive: true, encoding: "utf8" })
        .filter((name) => ext.test(name))
        .map((name) => join(dir, name));
}

// The CSS minifier folds animation-timeline into the animation shorthand, which can't hold a
// timeline, so browsers drop the whole declaration. Effects that play on entering view use the
// layout's observer instead.
const TIMELINE = /animation-timeline|animation\s*:[^;}]*\b(view|scroll)\(/;

describe("site motion", () => {
    it("has no scroll-driven animations in the source", () => {
        for (const file of files(join(ROOT, "src"), /\.(css|astro)$/)) {
            expect(TIMELINE.test(readFileSync(file, "utf8")), file).toBe(false);
        }
    });

    it("has no animation shorthand with a timeline in the built CSS", () => {
        for (const file of files(join(ROOT, "dist"), /\.css$/)) {
            expect(TIMELINE.test(readFileSync(file, "utf8")), file).toBe(false);
        }
    });
});
