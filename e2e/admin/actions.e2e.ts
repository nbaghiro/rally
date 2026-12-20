import { expect, test, type Page } from "@playwright/test";

import type { Driver } from "@rally/db/driver";
import { addPlayer } from "@rally/db/fixtures";

import { auditsFor, runTag, seedStaff, signedIn, stackDatabase, type Staff } from "./console.ts";

// Every action on a player needs a reason and writes an audit entry with it (product.md 6.2): the
// dialog refuses an empty reason without calling the API, and once confirmed the entry shows in
// the player's audit log and in `audits`. Each role takes the actions it's allowed.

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

/** Takes one action from the player page: an empty reason first, then a real one. */
async function act(page: Page, playerId: string, label: string, audit: string): Promise<void> {
    const before = (await auditsFor(db, playerId)).length;
    await page.getByRole("button", { name: label, exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: label, exact: true }).click();
    await expect(dialog.getByText("Write at least 3 characters.")).toBeVisible();
    expect(await auditsFor(db, playerId)).toHaveLength(before);

    const reason = `${label} for the test run ${tag}`;
    await dialog.getByLabel("Reason").fill(reason);
    await dialog.getByRole("button", { name: label, exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const log = page.locator(".panel", { has: page.getByRole("heading", { name: "Audit log" }) });
    await expect(log.getByRole("row", { name: new RegExp(reason) })).toBeVisible();
    expect(await auditsFor(db, playerId)).toContainEqual(
        expect.objectContaining({ action: audit, reason }),
    );
}

test("a moderator warns, restricts and lifts the restriction, each with a reason @s6.2", async ({
    page,
}) => {
    const id = await addPlayer(db, `mod_${tag}`.slice(0, 20));
    await signedIn(page, staff.moderator);
    await page.goto(`/#/players/${id}`);
    const actions = page.locator(".panel", { has: page.getByRole("heading", { name: "Actions" }) });
    await expect(actions.getByRole("button", { name: "Hold", exact: true })).toHaveCount(0);
    await expect(actions.getByRole("button", { name: "Grant Pro" })).toHaveCount(0);

    await act(page, id, "Warn", "player.warn");
    await act(page, id, "Restrict", "player.restrict");
    await expect(actions).toContainText("Restricted");
    await act(page, id, "Lift restriction", "player.unrestrict");
    await expect(actions).toContainText("In good standing");
});

test("support grants Pro with a reason and sees it on the player @s6.2", async ({ page }) => {
    const id = await addPlayer(db, `sup_${tag}`.slice(0, 20));
    await signedIn(page, staff.support);
    await page.goto(`/#/players/${id}`);
    const actions = page.locator(".panel", { has: page.getByRole("heading", { name: "Actions" }) });
    await expect(actions.getByRole("button")).toHaveText(["Grant Pro"]);
    await act(page, id, "Grant Pro", "pro.grant");
    const pro = page.locator(".panel", {
        has: page.getByRole("heading", { name: "Entitlements" }),
    });
    await expect(pro).toContainText("Pro");
});

test("a reviewer resets a rating with a reason @s6.2", async ({ page }) => {
    const id = await addPlayer(db, `rev_${tag}`.slice(0, 20));
    await signedIn(page, staff.reviewer);
    await page.goto(`/#/players/${id}`);
    await act(page, id, "Reset a rating", "rating.reset");
    const ratings = page.locator(".panel", { has: page.getByRole("heading", { name: "Ratings" }) });
    await expect(ratings).toContainText("Sprint");
});
