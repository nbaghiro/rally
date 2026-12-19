import { describe, expect, it } from "vitest";

import { scrub, scrubPath, scrubReport } from "./scrub.ts";

describe("scrub", () => {
    it("removes addresses, tokens, ids, push tokens and IPs", () => {
        const text =
            "amara@example.com sent Bearer abc.def eyJhbGciOi.eyJzdWIi.sig for " +
            "0193e1a0-0000-7000-8000-000000000002 from 203.0.113.9 " +
            "ExponentPushToken[xyz] with re_1234567890ab";
        const clean = scrub(text);
        for (const leak of ["amara", "abc.def", "eyJ", "0193e1a0", "203.0.113.9", "xyz", "re_1"]) {
            expect(clean).not.toContain(leak);
        }
    });

    it("drops query strings, usernames and room codes inside text", () => {
        expect(scrub("GET https://api.rally.app/v1/live?jwt=abc failed")).toBe(
            "GET https://api.rally.app/v1/live failed",
        );
        expect(scrub("opened /u/amara_k then /room/K7M2QX")).toBe(
            "opened /u/[name] then /room/[code]",
        );
    });

    it("keeps a path without its query or room code", () => {
        expect(scrubPath("https://rally.app/v1/rooms/K7M2QX?jwt=secret&email=a@b.co")).toBe(
            "/v1/rooms/[code]",
        );
        expect(scrubPath("https://rally.app/v1/matches/0193e1a0-0000-7000-8000-000000000002")).toBe(
            "/v1/matches/[id]",
        );
        expect(scrubPath("not a url")).toBe("[url]");
    });
});

describe("scrubReport", () => {
    it("removes the user, request headers and the device's name, and scrubs every string", () => {
        const event = {
            message: "No player amara@example.com",
            user: { id: "0193e1a0-0000-7000-8000-000000000002", ip_address: "{{auto}}" },
            request: {
                url: "https://api.rally.app/v1/players/amara?t=1",
                headers: { authorization: "Bearer abc" },
                query_string: "t=1",
            },
            contexts: {
                device: { name: "Amara's iPhone", model: "iPhone18,1" },
                os: { name: "iOS" },
            },
            breadcrumbs: [
                {
                    category: "fetch",
                    data: { url: "https://api.rally.app/v1/lobby?jwt=x", status_code: 200 },
                },
                { category: "navigation", data: { to: "/u/amara", from: "/r/K7M2QX" } },
            ],
            exception: { values: [{ type: "Error", value: "eyJa.eyJb.c rejected" }] },
            level: "error",
        };
        const clean = scrubReport(event);
        expect(clean).not.toHaveProperty("user");
        expect(clean.request).toEqual({ url: "/v1/players/amara" });
        expect(clean.contexts).toEqual({ device: { model: "iPhone18,1" }, os: { name: "iOS" } });
        expect(clean.breadcrumbs[0]?.data).toEqual({ url: "/v1/lobby", status_code: 200 });
        expect(clean.breadcrumbs[1]?.data).toEqual({ to: "/u/[name]", from: "/r/[code]" });
        expect(clean.exception.values[0]?.value).toBe("[token] rejected");
        expect(clean.message).toBe("No player [email]");
        expect(clean.level).toBe("error");
        expect(JSON.stringify(clean)).not.toMatch(/amara@|Bearer abc|0193e1a0|Amara's/);
    });
});
