import { describe, expect, it } from "vitest";

import { freshEmail, span } from "./neon-smoke.ts";

describe("neon-smoke", () => {
    it("tags the inbox so each run signs in a new user", () => {
        expect(freshEmail("naib@example.com", "abc")).toBe("naib+rally-smoke-abc@example.com");
        expect(freshEmail("naib+old@example.com", "x")).toBe("naib+rally-smoke-x@example.com");
        expect(() => freshEmail("nope", "x")).toThrow(/email/);
    });

    it("writes session lengths in days or hours", () => {
        expect(span(7 * 24 * 3_600_000)).toBe("7 days");
        expect(span(24 * 3_600_000)).toBe("24 hours");
    });
});
