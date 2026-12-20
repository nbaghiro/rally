import { expect, test } from "@playwright/test";

import { schedulePuzzles } from "@rally/db/daily";
import type { Driver } from "@rally/db/driver";
import { utcDate } from "@rally/rules/calendar";
import { DAILY_VERSION, buildDailyPool } from "@rally/rules/daily";

import { auditsFor, runTag, seedStaff, signedIn, stackDatabase, type Staff } from "./console.ts";

// Running the game from the console (product.md 6.2): an admin swaps a future day's daily puzzle
// for one of the replacements the console works out, and turns the maintenance banner on and off,
// which the apps read from GET /v1/config. Both need a reason and are audited.

const WORKER = process.env.E2E_WORKER_URL ?? "http://127.0.0.1:19501";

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

// Today's row and the order of config changes follow the Worker's clock. The API journeys move
// the stack's dev clock, so these two can't share a stack with them while they run.
test.beforeEach(async () => {
    const clock = (await (await fetch(`${WORKER}/v1/dev/clock`)).json()) as { offsetMs: number };
    expect(clock.offsetMs, "another suite has moved the stack's dev clock").toBe(0);
});

test("an admin swaps a future daily puzzle @s6.2", async ({ page }) => {
    // Rally is live: today's daily is saved, as it is once the first player opens it. The first
    // saved day is the launch day the daily numbers count from.
    await db.query(schedulePuzzles(buildDailyPool(DAILY_VERSION, utcDate(Date.now()), 1)));
    await signedIn(page, staff.admin);
    await page.getByRole("link", { name: "Daily schedule" }).click();
    const rows = page.locator("tbody tr");
    await expect(rows).toHaveCount(60, { timeout: 20_000 });
    await expect(rows.first()).toContainText("Today");

    // The last day shown is weeks away, so no player has opened it and no other suite plays it.
    const number = await rows.last().locator("td").first().innerText();
    const row = rows.filter({ has: page.locator("td:first-child", { hasText: number }) });
    const before = await row.locator("td").nth(2).innerText();
    await row.getByRole("button", { name: "Swap" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("exactly one shortest solution");
    const choices = dialog.locator("button.choice");
    expect(await choices.count()).toBeGreaterThan(1);
    await choices.nth(1).click();
    await expect(choices.nth(1)).toHaveAttribute("aria-pressed", "true");
    await dialog.getByRole("button", { name: "Swap" }).click();
    await expect(dialog.getByText("Write at least 3 characters.")).toBeVisible();
    const reason = `Too close to last week's target (${tag})`;
    await dialog.getByLabel("Reason").fill(reason);
    await dialog.getByRole("button", { name: "Swap" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(row.locator("td").nth(2)).not.toHaveText(before);
    await expect(row).not.toContainText("Not saved yet");

    const { rows: audits } = await db.query({
        text: `select target, reason, staff, data from audits
            where action = 'puzzle.swap' and reason = $1`,
        values: [reason],
    });
    expect(audits).toHaveLength(1);
    const audit = audits[0] as { target: string; data: { to: { target: number } } };
    const { rows: saved } = await db.query({
        text: "select target from puzzles where day = $1",
        values: [audit.target],
    });
    expect(saved).toEqual([{ target: audit.data.to.target }]);
});

test("the maintenance banner set in the console reaches the app's API @s6.2", async ({ page }) => {
    type Config = { maintenance: { message: string | null; until: string | null } | null };
    const config = async () =>
        ((await (await fetch(`${WORKER}/v1/config`)).json()) as Config).maintenance;
    expect(await config()).toBeNull();

    await signedIn(page, staff.admin);
    await page.getByRole("link", { name: "Config" }).click();
    const panel = page.locator(".panel", {
        has: page.getByRole("heading", { name: "Maintenance banner" }),
    });
    await expect(panel).toContainText("Off");
    const message = `Rally is down for a short update (${tag}). Duels are back within 10 minutes.`;
    await panel.getByLabel("Message").fill(message);
    try {
        await panel.getByRole("button", { name: "Turn on the banner" }).click();
        const dialog = page.getByRole("dialog", { name: "Show the maintenance banner" });
        await dialog.getByRole("button", { name: "Confirm" }).click();
        await expect(dialog.getByText("Write at least 3 characters.")).toBeVisible();
        await dialog.getByLabel("Reason").fill(`Database upgrade (${tag})`);
        await dialog.getByRole("button", { name: "Confirm" }).click();
        await expect(dialog).toHaveCount(0);
        await expect(panel).toContainText("On");
        expect(await config()).toEqual(expect.objectContaining({ message }));
    } finally {
        // Turn it off whatever happened, so no other suite on this stack sees maintenance.
        if (await panel.getByRole("button", { name: "Turn off the banner" }).isVisible()) {
            await panel.getByRole("button", { name: "Turn off the banner" }).click();
            const off = page.getByRole("dialog", { name: "Turn off the maintenance banner" });
            await off.getByLabel("Reason").fill(`Upgrade finished (${tag})`);
            await off.getByRole("button", { name: "Confirm" }).click();
            await expect(off).toHaveCount(0);
        }
    }
    await expect(panel).toContainText("Off");
    expect(await config()).toBeNull();
    const history = page.locator(".panel", { has: page.getByRole("heading", { name: "Changes" }) });
    await expect(history).toContainText(`Database upgrade (${tag})`);
    await expect(history).toContainText(`Upgrade finished (${tag})`);
    const audits = (await auditsFor(db, "config")).filter((a) => a.reason.includes(tag));
    expect(audits.map((a) => a.action)).toEqual(["config.maintenance", "config.maintenance"]);
});
