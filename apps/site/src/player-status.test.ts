import { describe, expect, it } from "vitest";

import { webPlayerUp } from "./player-status.ts";

function reply(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), { status });
}

describe("webPlayerUp", () => {
    it("is up when health and config both answer", async () => {
        const up = await webPlayerUp(async (url) =>
            String(url).endsWith("/health") ? reply(200, { ok: true }) : reply(200, {}),
        );
        expect(up).toBe(true);
    });

    it("is down when config fails or the Worker can't be reached", async () => {
        expect(
            await webPlayerUp(async (url) =>
                String(url).endsWith("/health") ? reply(200, { ok: true }) : reply(503, {}),
            ),
        ).toBe(false);
        expect(
            await webPlayerUp(async () => {
                throw new TypeError("Failed to fetch");
            }),
        ).toBe(false);
    });
});
