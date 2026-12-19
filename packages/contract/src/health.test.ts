import { describe, expect, it } from "vitest";

import { Health } from "./health.ts";
import { PROTOCOL } from "./protocol.ts";

describe("health", () => {
    it("accepts the Worker's reply", () => {
        const reply = { ok: true, service: "rally", protocol: PROTOCOL, standIns: true };
        expect(Health.parse(reply)).toEqual(reply);
    });

    it("refuses a reply from another protocol", () => {
        const reply = { ok: true, service: "rally", protocol: "rally.v0", standIns: false };
        expect(Health.safeParse(reply).success).toBe(false);
    });
});
