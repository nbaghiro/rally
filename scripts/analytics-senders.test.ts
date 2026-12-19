import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");
const APP = join(ROOT, "apps/app/src");

/** The names in the contract's EVENT_NAMES list. */
function eventNames(): string[] {
    const text = readFileSync(join(ROOT, "packages/contract/src/events.ts"), "utf8");
    const list = /EVENT_NAMES = \[([^\]]*)\]/.exec(text)?.[1] ?? "";
    return [...list.matchAll(/"([a-z_]+)"/g)].map((match) => match[1] as string);
}

describe("app analytics", () => {
    it("has a sender in the app for every event product.md 6.3 names", () => {
        const names = eventNames();
        expect(names.length).toBeGreaterThan(30);
        const senders = readdirSync(APP)
            .filter((name) => /\.tsx?$/.test(name) && !name.includes(".test."))
            .map((name) => readFileSync(join(APP, name), "utf8"))
            .filter((text) => /\btrack(FirstDuel)?\(/.test(text));
        const missing = names.filter((name) => !senders.some((text) => text.includes(`"${name}"`)));
        expect(missing).toEqual([]);
    });
});
