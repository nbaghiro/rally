import { describe, expect, it } from "vitest";

import { databaseUrl, LOCAL_DATABASE_URL } from "./connection.ts";

describe("databaseUrl", () => {
    it("falls back to Docker Postgres", () => {
        expect(databaseUrl(undefined)).toBe(LOCAL_DATABASE_URL);
        expect(databaseUrl(" ")).toBe(LOCAL_DATABASE_URL);
    });

    it("keeps a given string and refuses anything else", () => {
        expect(databaseUrl("postgresql://a@b/c")).toBe("postgresql://a@b/c");
        expect(() => databaseUrl("mysql://a@b/c")).toThrow(/postgres/);
    });
});
