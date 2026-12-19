import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
    codeFrom,
    loadEmail,
    loadUsername,
    make,
    readSessions,
    refresh,
    type Fetch,
} from "./load-accounts.ts";
import { readAccounts } from "./load.ts";

/** The Worker's sign-in routes as the load accounts use them, with one profile per player. */
function workerStandIn(existing: Set<string> = new Set()) {
    const profiles = new Map<string, string>();
    const calls: string[] = [];
    const fetcher: Fetch = async (url, init) => {
        const path = new URL(url).pathname;
        calls.push(path);
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, string>;
        const reply = (status: number, json: unknown) =>
            new Response(JSON.stringify(json), { status });
        if (path === "/v1/auth/email/start") return new Response(null, { status: 204 });
        if (path === "/v1/auth/email/verify") {
            if (body.code !== "000000") return reply(400, { error: { code: "code_wrong" } });
            const id = `p-${body.email}`;
            if (existing.has(body.email ?? "")) profiles.set(id, "taken_name");
            return reply(200, {
                jwt: `jwt-${id}`,
                session: `session-${id}`,
                playerId: id,
                needsProfile: !profiles.has(id),
                expiresAt: "2026-12-19T12:15:00.000Z",
            });
        }
        if (path === "/v1/auth/sign-up") {
            const id = (init?.headers as Record<string, string>).authorization?.slice(11) ?? "";
            profiles.set(id, body.username ?? "");
            return reply(200, { me: { username: body.username } });
        }
        if (path === "/v1/me") {
            const id = (init?.headers as Record<string, string>).authorization?.slice(11) ?? "";
            return reply(200, { username: profiles.get(id) });
        }
        if (path === "/v1/auth/refresh") {
            return reply(200, {
                jwt: `fresh-${body.session}`,
                expiresAt: "2026-12-19T12:30:00.000Z",
            });
        }
        return reply(404, { error: { code: "not_found" } });
    };
    return { fetcher, calls, profiles };
}

let dir = "";
afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
});

describe("load accounts", () => {
    it("tags one inbox per account and makes valid usernames", () => {
        expect(loadEmail("Load+old@Example.org", 7)).toBe("load+rally-load-7@example.org");
        expect(() => loadEmail("nope", 1)).toThrow();
        expect(loadUsername(42)).toBe("load_0042");
        expect(loadUsername(1999)).toMatch(/^[a-z0-9._]{3,20}$/);
    });

    it("reads Better Auth's stored code with or without the attempt count", () => {
        expect(codeFrom("123456:0")).toBe("123456");
        expect(codeFrom("654321")).toBe("654321");
        expect(codeFrom("$2a$10$hashed")).toBeNull();
    });

    it("makes, resumes and refreshes into the file load.ts reads", async () => {
        dir = mkdtempSync(join(tmpdir(), "rally-load-"));
        const sessions = join(dir, "sessions.jsonl");
        const out = join(dir, "accounts.jsonl");
        const worker = workerStandIn(new Set(["load+rally-load-2@rally.test"]));
        const options = {
            fetcher: worker.fetcher,
            api: "http://worker",
            email: "load@rally.test",
            sessions,
            codes: async () => "000000",
            concurrency: 3,
        };

        expect(await make({ ...options, count: 3 })).toBe(0);
        expect(worker.calls.filter((path) => path === "/v1/auth/sign-up")).toHaveLength(2);
        expect(await make({ ...options, count: 5 })).toBe(0);
        const saved = readSessions(readFileSync(sessions, "utf8"));
        expect(saved.map((s) => s.index).sort()).toEqual([0, 1, 2, 3, 4]);
        expect(saved.find((s) => s.index === 2)?.username).toBe("taken_name");
        expect(worker.calls.filter((path) => path === "/v1/auth/email/start")).toHaveLength(5);

        expect(await refresh({ ...options, out })).toBe(0);
        const accounts = readAccounts(readFileSync(out, "utf8"));
        expect(accounts).toHaveLength(5);
        expect(accounts[0]?.jwt).toBe("fresh-session-p-load+rally-load-0@rally.test");
    });

    it("reports accounts whose code is refused and keeps the rest", async () => {
        dir = mkdtempSync(join(tmpdir(), "rally-load-"));
        const worker = workerStandIn();
        const status = await make({
            fetcher: worker.fetcher,
            api: "http://worker",
            email: "load@rally.test",
            count: 2,
            sessions: join(dir, "sessions.jsonl"),
            codes: async (email) => (email.includes("-1@") ? "111111" : "000000"),
            concurrency: 1,
        });
        expect(status).toBe(1);
        expect(readSessions(readFileSync(join(dir, "sessions.jsonl"), "utf8"))).toHaveLength(1);
    });
});
