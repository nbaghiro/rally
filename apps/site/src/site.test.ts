import { readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { FONT_FILES } from "@rally/brand/tokens";

describe("site assets", () => {
    it("serves every font the brand renders", () => {
        const fonts = readdirSync(join(import.meta.dirname, "..", "public", "fonts"));
        for (const font of FONT_FILES) expect(fonts).toContain(`${font}.ttf`);
    });
});
