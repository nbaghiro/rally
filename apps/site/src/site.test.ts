import { readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { FONT_FILES } from "@rally/brand/tokens";

describe("site assets", () => {
    const fonts = readdirSync(join(import.meta.dirname, "..", "public", "fonts"));

    it("has every font the brand renders", () => {
        for (const font of FONT_FILES) expect(fonts).toContain(`${font}.ttf`);
    });

    it("serves each font as a cut-down WOFF2, made by pnpm --filter site fonts", () => {
        for (const font of FONT_FILES) expect(fonts).toContain(`${font}.woff2`);
    });
});
