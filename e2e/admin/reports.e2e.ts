import { expect, test } from "@playwright/test";

import type { Driver } from "@rally/db/driver";
import { addPlayer } from "@rally/db/fixtures";
import { fileReport } from "@rally/db/safety";

import { auditsFor, runTag, seedStaff, signedIn, stackDatabase, type Staff } from "./console.ts";

// The report queue (product.md 5.3 and 6.2): a moderator takes an open report, finds it under
// "Assigned to me", closes it with an outcome and a reason, and the close is in the audit log.
// A username report is upheld by forcing a rename, which closes the report with it.

let db: Driver;
let staff: Staff;
let tag: string;

test.beforeAll(async () => {
    db = stackDatabase();
    tag = runTag();
    staff = await seedStaff(db, tag);
});

test.afterAll(async () => {
    await db.close();
});

async function report(reason: "harassment" | "username", note: string) {
    const reporter = await addPlayer(db, `by_${reason.slice(0, 3)}_${tag}`.slice(0, 20));
    const subject = await addPlayer(db, `of_${reason.slice(0, 3)}_${tag}`.slice(0, 20));
    await db.query(
        fileReport({
            reporterId: reporter,
            subjectId: subject,
            matchId: null,
            reason,
            note,
            at: new Date(Date.now() - 3_600_000).toISOString(),
        }),
    );
    return subject;
}

test("a moderator takes a report and closes it with a reason @s5.3 @s6.2", async ({ page }) => {
    const note = `Rude messages after every duel (${tag})`;
    const subject = await report("harassment", note);

    await signedIn(page, staff.moderator);
    await page.getByRole("link", { name: "Reports" }).click();
    const row = page.getByRole("row", { name: new RegExp(note.replace(/[()]/g, "\\$&")) });
    await expect(row).toContainText("Harassment");
    await expect(row).toContainText("Open");
    await row.getByRole("button", { name: "Take" }).click();
    await expect(row).toContainText("Assigned");
    await expect(row).toContainText(staff.moderator);

    await page.getByRole("link", { name: "Assigned to me" }).click();
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: "Close" }).click();
    const dialog = page.getByRole("dialog", { name: "Close this report" });
    await dialog.getByLabel("Outcome").selectOption("dismissed");
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog.getByText("Write at least 3 characters.")).toBeVisible();
    expect(await auditsFor(db, subject)).toEqual([]);
    const reason = `Read the match chat, nothing against the rules (${tag})`;
    await dialog.getByLabel("Reason").fill(reason);
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(row).toHaveCount(0);

    await page.getByRole("link", { name: "Closed" }).click();
    await expect(row).toContainText("Dismissed");
    expect(await auditsFor(db, subject)).toEqual([
        { action: "report.close", reason, staff: staff.moderator },
    ]);
});

test("a forced rename upholds the username report @s5.3 @s6.2", async ({ page }) => {
    const note = `Offensive username (${tag})`;
    const subject = await report("username", note);

    await signedIn(page, staff.moderator);
    await page.goto(`/#/players/${subject}`);
    const reports = page.locator(".panel", {
        has: page.getByRole("heading", { name: "Reports about this player" }),
    });
    await expect(reports).toContainText(note);
    await page.getByRole("button", { name: "Force rename" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Reason").fill(`Username breaks the community rules (${tag})`);
    await dialog.getByRole("button", { name: "Force rename" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^@player_\d+$/);
    await expect(reports).toContainText("Upheld");
    expect((await auditsFor(db, subject)).map((a) => a.action)).toContain("player.rename");
});
