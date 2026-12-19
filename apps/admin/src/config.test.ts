import { describe, expect, it } from "vitest";

import { ConfigChange } from "@rally/contract/admin";

import { changeFor, untilIso } from "./config.tsx";

describe("config changes", () => {
    it("needs a reason and builds bodies the contract accepts", () => {
        expect(changeFor({ key: "min_protocol", version: "2" }, "")).toBeNull();
        for (const change of [
            changeFor(
                { key: "maintenance", on: true, message: "Back at 10:00 UTC", until: "" },
                "Database upgrade",
            ),
            changeFor({ key: "maintenance", on: false, message: "", until: "" }, "Upgrade done"),
            changeFor({ key: "min_protocol", version: "2" }, "Old clients break"),
            changeFor({ key: "flag", name: "share_cards", on: true }, "Ready for everyone"),
        ]) {
            expect(ConfigChange.safeParse(change).success).toBe(true);
        }
    });

    it("refuses a version that isn't a whole number", () => {
        expect(changeFor({ key: "min_protocol", version: "1.5" }, "A reason")).toBeNull();
    });

    it("reads an empty end time as no end", () => {
        expect(untilIso("")).toBeNull();
        expect(untilIso("2027-01-02T09:30")).toMatch(/^2027-01-02T/);
    });
});
