import { describe, expect, it } from "vitest";

import { PROTOCOL } from "@rally/contract/protocol";

import { readStatus } from "./status.ts";

function replying(status: number, body: unknown): typeof fetch {
    return () => Promise.resolve(new Response(JSON.stringify(body), { status }));
}

describe("readStatus", () => {
    it("reports an API running with stand-ins", async () => {
        const body = { ok: true, service: "rally", protocol: PROTOCOL, standIns: true };
        expect(await readStatus(replying(200, body))).toEqual({ state: "up", standIns: true });
    });

    it("reports an error status and an unexpected reply", async () => {
        expect(await readStatus(replying(503, {}))).toMatchObject({ state: "down" });
        expect(await readStatus(replying(200, { ok: true }))).toMatchObject({ state: "down" });
    });

    it("reports an unreachable API", async () => {
        const failing: typeof fetch = () => Promise.reject(new Error("refused"));
        expect(await readStatus(failing)).toEqual({
            state: "down",
            message: "The API could not be reached.",
        });
    });
});
