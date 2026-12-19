import { describe, expect, it } from "@jest/globals";
import { smoke } from "@rally/rules/smoke";
import expected from "@rally/rules/smoke.json";

// The rules smoke run through the app's Babel preset and module resolution under jest-expo,
// compared with the output committed from Node.
describe("rules smoke run in the app", () => {
    it("matches the committed output", () => {
        expect(JSON.parse(JSON.stringify(smoke()))).toEqual(expected);
    });
});
