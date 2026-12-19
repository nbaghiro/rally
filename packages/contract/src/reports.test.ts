import { describe, expect, it } from "vitest";

import { ReportAdd } from "./reports.ts";

const subjectId = "0193e1a0-0000-7000-8000-000000000002";

describe("reports", () => {
    it("needs a note only for another reason", () => {
        expect(ReportAdd.safeParse({ subjectId, reason: "cheating" }).success).toBe(true);
        expect(ReportAdd.safeParse({ subjectId, reason: "other" }).success).toBe(false);
        expect(ReportAdd.safeParse({ subjectId, reason: "other", note: "  " }).success).toBe(false);
        expect(ReportAdd.safeParse({ subjectId, reason: "other", note: "Spam" }).success).toBe(
            true,
        );
    });
});
