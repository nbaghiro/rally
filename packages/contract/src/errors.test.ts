import { describe, expect, it } from "vitest";

import { CLOSE_CODES, ERROR_CODES, ErrorBody, ErrorMessage, errorStatus } from "./errors.ts";

describe("errors", () => {
    it("maps every code to an HTTP error status", () => {
        for (const [code, status] of Object.entries(ERROR_CODES)) {
            expect(status, code).toBeGreaterThanOrEqual(400);
            expect(status, code).toBeLessThan(600);
        }
        expect(errorStatus("username_taken")).toBe(409);
        expect(errorStatus("update_required")).toBe(426);
    });

    it("accepts the error envelope and refuses unknown codes", () => {
        const body = {
            error: {
                code: "username_taken",
                field: "username",
                suggestions: ["amara_o2"],
            },
        };
        expect(ErrorBody.parse(body)).toEqual(body);
        expect(ErrorBody.safeParse({ error: { code: "teapot" } }).success).toBe(false);
        expect(ErrorMessage.parse({ type: "error", code: "in_duel", ref: 4 }).code).toBe("in_duel");
    });

    it("keeps socket close codes in the application range and distinct", () => {
        const codes = Object.values(CLOSE_CODES);
        expect(new Set(codes).size).toBe(codes.length);
        for (const code of codes) expect(code >= 4000 && code <= 4999).toBe(true);
    });
});
