import { afterEach, describe, expect, it, vi } from "vitest";

import type { ConfigVars } from "./config.ts";
import { parseDsn, reportError, sentryEvent } from "./sentry.ts";

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("events", () => {
    it("builds an event with no user data", () => {
        const event = sentryEvent(
            {
                error: new Error("No player a@b.co"),
                where: "GET /v1/lobby",
                url: "https://x/v1/lobby?t=1",
            },
            "production",
            0,
        );
        expect(event.exception.values[0]?.value).toBe("No player [email]");
        expect(event.request?.url).toBe("/v1/lobby");
        expect(event.user).toEqual({ ip_address: null });
    });
});

describe("reporting", () => {
    it("reads a DSN and refuses one that isn't Sentry's shape", () => {
        expect(parseDsn("https://key@o1.ingest.sentry.io/42")).toEqual({
            endpoint: "https://o1.ingest.sentry.io/api/42/envelope/",
            key: "key",
            dsn: "https://key@o1.ingest.sentry.io/42",
        });
        expect(parseDsn("http://key@localhost/42")).toBeNull();
        expect(parseDsn("nonsense")).toBeNull();
    });

    it("does nothing locally or without a DSN", async () => {
        const fetcher = vi.fn();
        vi.stubGlobal("fetch", fetcher);
        const local = { RALLY_STAND_INS: "1", SENTRY_DSN: "https://k@o1.ingest.sentry.io/1" };
        expect(
            await reportError(local as ConfigVars, { error: new Error("x"), where: "test" }),
        ).toBe(false);
        expect(await reportError({} as ConfigVars, { error: new Error("x"), where: "test" })).toBe(
            false,
        );
        expect(fetcher).not.toHaveBeenCalled();
    });

    it("posts an envelope with the key when a DSN is set", async () => {
        const fetcher = vi.fn(async () => new Response("{}"));
        vi.stubGlobal("fetch", fetcher);
        const env = { SENTRY_DSN: "https://k@o1.ingest.sentry.io/1" } as ConfigVars;
        expect(await reportError(env, { error: new Error("boom"), where: "job nightly" })).toBe(
            true,
        );
        const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe("https://o1.ingest.sentry.io/api/1/envelope/");
        expect(String((init.headers as Record<string, string>)["x-sentry-auth"])).toContain(
            "sentry_key=k",
        );
        expect(String(init.body).split("\n")).toHaveLength(3);
    });
});
