import { smoke } from "@rally/rules/smoke";
import expected from "@rally/rules/smoke.json" with { type: "json" };
import { describe, expect, it } from "vitest";

// The rules smoke run inside workerd, compared with the output committed from Node.
describe("rules smoke run in workerd", () => {
    it("runs in the Workers runtime", () => {
        expect(navigator.userAgent).toBe("Cloudflare-Workers");
    });

    it("matches the committed output", () => {
        expect(JSON.parse(JSON.stringify(smoke()))).toEqual(expected);
    });
});
