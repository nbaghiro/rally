import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
    check,
    collect,
    readInventory,
    readMaestro,
    readPlaywright,
    render,
    REQUIRED,
    ROOT,
} from "./coverage.ts";

const PRODUCT = readFileSync(join(ROOT, ".docs/product.md"), "utf8");

describe("readInventory", () => {
    it("takes the 35 surfaces and marks the 33 that ship in v1", () => {
        const surfaces = readInventory(PRODUCT);
        expect(surfaces).toHaveLength(35);
        const later = surfaces.filter((s) => !s.v1).map((s) => s.id);
        expect(later).toEqual(["2.7", "2.12"]);
    });

    it("agrees with the required platforms", () => {
        const v1 = readInventory(PRODUCT)
            .filter((s) => s.v1)
            .map((s) => s.id);
        expect(v1.sort()).toEqual(Object.keys(REQUIRED).sort());
    });
});

describe("readPlaywright", () => {
    it("reads tags from test titles and from a describe block's tag option", () => {
        const text = [
            'test("plays a duel @s2.4 @s2.8", async ({ page }) => {});',
            '// test("commented out @s3.1", async () => {});',
            'test.describe("rooms", { tag: "@s2.10" }, () => {',
            '    test("joins by code", async () => {});',
            "});",
        ].join("\n");
        const tests = readPlaywright("e2e/api/x.e2e.ts", text, "api");
        expect(tests.map((t) => [t.title, t.surfaces.sort()])).toEqual([
            ["plays a duel", ["2.10", "2.4", "2.8"]],
            ["joins by code", ["2.10"]],
        ]);
    });

    it("skips tests with no surface tag", () => {
        expect(readPlaywright("f", 'test("plain", async () => {});', "site")).toEqual([]);
    });
});

describe("readMaestro", () => {
    it("reads surface and platform tags from the header", () => {
        const flow = readMaestro(
            "apps/app/maestro/x.yaml",
            "appId: x\nname: lobby\ntags: [s2.1, s3.5, ios]\n---\n- launchApp\n",
        );
        expect(flow).toEqual({
            file: "apps/app/maestro/x.yaml",
            title: "lobby",
            platforms: ["ios"],
            surfaces: ["2.1", "3.5"],
        });
    });

    it("ignores a flow with no tags", () => {
        expect(readMaestro("f", "appId: x\n---\n- launchApp\n")).toBeUndefined();
    });
});

describe("check", () => {
    it("lists each required surface and platform with no tagged test", () => {
        const report = check(PRODUCT, [
            { file: "a.e2e.ts", title: "site", platforms: ["site"], surfaces: ["1.1"] },
        ]);
        expect(report.missing).not.toContainEqual({ id: "1.1", platform: "site" });
        expect(report.missing).toContainEqual({ id: "2.4", platform: "ios" });
        expect(report.problems).toEqual([]);
    });

    it("flags unknown surfaces and Maestro flows with no platform", () => {
        const report = check(PRODUCT, [
            { file: "x.yaml", title: "x", platforms: [], surfaces: ["9.9"] },
        ]);
        expect(report.problems).toEqual([
            "x.yaml is tagged s9.9, which isn't a surface",
            "x.yaml has surface tags but no ios or android tag",
        ]);
    });

    it("renders the matrix with v1.1 surfaces out of scope", () => {
        const text = render(check(PRODUCT, collect()));
        expect(text).toContain("| 2.4 | Sprint |");
        expect(text).toContain("- 2.12 Weekly events (v1.1)");
        expect(text).not.toContain("| 2.7 |");
    });
});
