import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { ApiError, call, pathFor } from "./api.ts";

class MemoryStorage {
    private values = new Map<string, string>();
    getItem(key: string) {
        return this.values.get(key) ?? null;
    }
    setItem(key: string, value: string) {
        this.values.set(key, value);
    }
    removeItem(key: string) {
        this.values.delete(key);
    }
    clear() {
        this.values.clear();
    }
}

beforeAll(() => {
    vi.stubGlobal("sessionStorage", new MemoryStorage());
});

function replying(status: number, body: unknown, seen: RequestInit[] = []): typeof fetch {
    return (_url, init) => {
        seen.push(init ?? {});
        return Promise.resolve(new Response(JSON.stringify(body), { status }));
    };
}

afterEach(() => {
    sessionStorage.clear();
});

describe("pathFor", () => {
    it("fills parameters and drops empty query values", () => {
        expect(pathFor("GET /v1/admin/players/:id", { id: "a b" })).toEqual({
            method: "GET",
            url: "/v1/admin/players/a%20b",
        });
        expect(pathFor("GET /v1/admin/reports", {}, { status: "mine", x: undefined })).toEqual({
            method: "GET",
            url: "/v1/admin/reports?status=mine",
        });
    });
});

describe("call", () => {
    it("sends the stand-in Access token and checks the reply", async () => {
        sessionStorage.setItem("rally.admin.access", "token-1");
        const seen: RequestInit[] = [];
        const staff = await call(
            "GET /v1/admin/me",
            {},
            replying(200, { email: "ada@rally.test", role: "reviewer" }, seen),
        );
        expect(staff).toEqual({ email: "ada@rally.test", role: "reviewer" });
        expect((seen[0]!.headers as Record<string, string>)["Cf-Access-Jwt-Assertion"]).toBe(
            "token-1",
        );
    });

    it("turns error bodies into codes and forgets a rejected token", async () => {
        sessionStorage.setItem("rally.admin.access", "old");
        const failing = replying(401, { error: { code: "unauthorized" } });
        await expect(call("GET /v1/admin/me", {}, failing)).rejects.toMatchObject({
            code: "unauthorized",
            status: 401,
        });
        expect(sessionStorage.getItem("rally.admin.access")).toBeNull();
    });

    it("refuses a reply that breaks the contract", async () => {
        const error = await call("GET /v1/admin/me", {}, replying(200, { email: "x" })).catch(
            (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(ApiError);
        expect((error as ApiError).code).toBe("bad_reply");
    });

    it("reports an unreachable API", async () => {
        const down: typeof fetch = () => Promise.reject(new Error("refused"));
        await expect(call("GET /v1/admin/me", {}, down)).rejects.toMatchObject({ code: "network" });
    });
});
