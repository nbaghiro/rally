import { describe, expect, it } from "vitest";

import { deletionEmail, fairPlayEmail, welcomeEmail, type FairPlayDecision } from "./email.ts";

describe("account emails", () => {
    it("say what happened and what the player can do, with no em dashes", () => {
        const emails = [
            welcomeEmail({ to: "a@rally.test", username: "amara_o", playerId: "p1" }),
            deletionEmail({
                to: "a@rally.test",
                deletesAt: "2027-01-18T10:00:00Z",
                playerId: "p1",
            }),
            ...(["warning", "reset", "suspended", "banned", "appeal"] as FairPlayDecision[]).map(
                (decision) =>
                    fairPlayEmail({
                        to: "a@rally.test",
                        decision,
                        ...(decision === "reset" ? { detail: "Sprint" } : {}),
                        siteUrl: "https://rally.app",
                        caseId: "c1",
                    }),
            ),
        ];
        for (const email of emails) {
            expect(email.text).not.toMatch(/—/);
            expect(email.html).not.toMatch(/—/);
            expect(email.idempotencyKey).toBeTruthy();
        }
        expect(emails[1]?.subject).toBe("Your Rally account will be deleted on 18 January 2027");
        expect(emails[1]?.text).toContain("sign in again before then");
        expect(emails[3]?.text).toContain("reset your Sprint rating");
        expect(emails[2]?.text).toContain("appeal within 30 days");
    });

    it("escapes what the player typed", () => {
        const email = welcomeEmail({ to: "a@rally.test", username: "<b>x</b>", playerId: "p" });
        expect(email.html).not.toContain("<b>x</b>");
    });
});
