import { describe, expect, it } from "vitest";

import { driverName } from "./driver.ts";

describe("driverName", () => {
    it("defaults to Hyperdrive with pg", () => {
        expect(driverName(undefined)).toBe("pg");
        expect(driverName(" ")).toBe("pg");
    });

    it("accepts the HTTP fallback and refuses anything else", () => {
        expect(driverName("http")).toBe("http");
        expect(() => driverName("websocket")).toThrow(/pg, http/);
    });
});
