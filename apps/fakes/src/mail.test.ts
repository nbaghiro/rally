import { describe, expect, it } from "vitest";

import { codeFromSubject } from "./mail.ts";

describe("mail code", () => {
    it("reads the code from the sign-in email's subject", () => {
        expect(codeFromSubject("482913 is your Rally sign-in code")).toBe("482913");
    });

    it("ignores other mail", () => {
        expect(codeFromSubject("Your data export is ready")).toBeNull();
        expect(codeFromSubject(undefined)).toBeNull();
    });
});
