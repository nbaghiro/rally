import { expect, test } from "@playwright/test";

import type { Driver } from "@rally/db/driver";
import { addPlayer } from "@rally/db/fixtures";
import { addSanction, fileReport } from "@rally/db/safety";
import { SPRINT_LENGTH, questionText, sprintStream, type SprintBand } from "@rally/rules/sprint";

import {
    asPlayer,
    auditsFor,
    playerToken,
    runTag,
    seedPlayer,
    seedStaff,
    signedIn,
    stackDatabase,
    type Staff,
} from "./console.ts";

// Fair play in the console (product.md 5.4 and 6.2): the match inspector rebuilds a recorded
// match's questions from its seed with the rules package, the fair-play queue lets a reviewer
// take a held player's case and clear it with a reason, a hold placed in the console takes the
// player off the leaderboard without telling them, and voiding a match needs a reason too.

test.describe.configure({ timeout: 120_000 });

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

test("the inspector replays a recorded match from its seed @s5.4 @s6.2", async ({ page }) => {
    const username = `seed_${tag}`.slice(0, 20);
    const { matches } = await seedPlayer(db, username);
    const matchId = matches[matches.length - 1] ?? "";

    await signedIn(page, staff.reviewer);
    await page.goto(`/#/matches/${matchId}`);
    await expect(page.getByRole("heading", { name: "Match", exact: true })).toBeVisible();
    const facts = page.locator(".facts");
    await expect(facts).toContainText("Sprint, Rated");
    const seed = Number(await facts.locator("dt:text-is('Seed') + dd").textContent());
    const generator = Number(await facts.locator("dt:text-is('Generator') + dd").textContent());
    const band = Number(await facts.locator("dt:text-is('Band') + dd").textContent());
    expect(seed).toBe(1234);

    // The same questions, rebuilt here from the seed independently of the console.
    const stream = sprintStream(generator, seed, band as SprintBand, { length: SPRINT_LENGTH });
    const replay = page.locator(".panel", {
        has: page.getByRole("heading", { name: "Replay from seed" }),
    });
    const rows = replay.locator("tbody tr");
    await expect(rows).toHaveCount(5);
    for (let idx = 0; idx < 5; idx++) {
        const question = stream[idx];
        if (!question) throw new Error(`No question ${idx + 1} in the rebuilt stream.`);
        const row = rows.nth(idx);
        await expect(row.locator("td").nth(0)).toHaveText(String(idx + 1));
        await expect(row.locator("td").nth(1).locator(".disp")).toHaveText(questionText(question));
        await expect(row.locator("td").nth(2)).toHaveText(String(question.answer));
    }
    await expect(replay).not.toContainText("couldn't be rebuilt");

    // Voiding needs a reason and is written to the match's audit log.
    await page.getByRole("button", { name: "Void this match" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Void match" }).click();
    await expect(dialog.getByText("Write at least 3 characters.")).toBeVisible();
    expect(await auditsFor(db, matchId)).toEqual([]);
    const reason = `Replay shows a scripted run (${tag})`;
    await dialog.getByLabel("Reason").fill(reason);
    await dialog.getByRole("button", { name: "Void match" }).click();
    await expect(page.getByText("This match is void. No rating changed.")).toBeVisible();
    const audits = page.locator(".panel", {
        has: page.getByRole("heading", { name: "Audit log" }),
    });
    await expect(audits).toContainText(reason);
    expect(await auditsFor(db, matchId)).toEqual([
        { action: "match.void", reason, staff: staff.reviewer },
    ]);
});

test("a reviewer takes a held case from the queue and clears it @s5.4 @s6.2", async ({ page }) => {
    const username = `held_${tag}`.slice(0, 20);
    const reporter = await addPlayer(db, `rep_${tag}`.slice(0, 20));
    const { id, matches } = await seedPlayer(db, username);
    await db.transaction([
        addSanction({
            playerId: id,
            type: "hold",
            startsAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
            endsAt: null,
            reason: "Recent suspicion over the hold threshold",
            staff: null,
        }),
        fileReport({
            reporterId: reporter,
            subjectId: id,
            matchId: matches[0] ?? null,
            reason: "cheating",
            note: `Answers far too fast (${tag})`,
            at: new Date(Date.now() - 3_600_000).toISOString(),
        }),
    ]);

    await signedIn(page, staff.reviewer);
    await page.getByRole("link", { name: "Fair-play queue" }).click();
    const row = page.getByRole("row", { name: new RegExp(`@${username}`) });
    await expect(row).toContainText("Recent suspicion over the hold threshold");
    await expect(row).toContainText("Unassigned");
    await row.getByRole("button", { name: "Take" }).click();
    await expect(row).toContainText("Yours");

    await row.getByRole("button", { name: "Clear hold" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Clear hold" }).click();
    await expect(dialog.getByText("Write at least 3 characters.")).toBeVisible();
    const reason = `Reviewed the matches, times are human (${tag})`;
    await dialog.getByLabel("Reason").fill(reason);
    await dialog.getByRole("button", { name: "Clear hold" }).click();
    await expect(row).toHaveCount(0);

    expect(await auditsFor(db, id)).toContainEqual({
        action: "hold.clear",
        reason,
        staff: staff.reviewer,
    });
    const { rows } = await db.query({
        text: "select outcome, staff from reports where subject_id = $1",
        values: [id],
    });
    expect(rows).toEqual([{ outcome: "dismissed", staff: staff.reviewer }]);
});

test("a hold placed in the console reaches the player without telling them @s5.4 @s6.2", async ({
    page,
}) => {
    const username = `hold_${tag}`.slice(0, 20);
    const { id } = await seedPlayer(db, username);
    const jwt = await playerToken(username);
    type Board = { you: { rank: number } | null; ineligible: string | null };
    const before = await asPlayer<Board>(jwt, "/v1/leaderboards/sprint?scope=global");
    expect(before.you).not.toBeNull();

    await signedIn(page, staff.admin);
    await page.goto(`/#/players/${id}`);
    const actions = page.locator(".panel", { has: page.getByRole("heading", { name: "Actions" }) });
    await expect(actions).toContainText("In good standing");
    await actions.getByRole("button", { name: "Hold", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("They aren't told.");
    await dialog.getByRole("button", { name: "Hold", exact: true }).click();
    await expect(dialog.getByText("Write at least 3 characters.")).toBeVisible();
    const reason = `Reaction times well under the floor (${tag})`;
    await dialog.getByLabel("Reason").fill(reason);
    await dialog.getByRole("button", { name: "Hold", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(actions).toContainText("On hold");
    expect(await auditsFor(db, id)).toContainEqual({
        action: "player.hold",
        reason,
        staff: staff.admin,
    });

    // Off the board, with no reason given, as product.md 5.4 says. A place is cached for up to a
    // minute, like the boards themselves.
    await expect
        .poll(() => asPlayer<Board>(jwt, "/v1/leaderboards/sprint?scope=global"), {
            timeout: 75_000,
            intervals: [5_000],
        })
        .toEqual(expect.objectContaining({ you: null, ineligible: null }));

    await page.getByRole("link", { name: "Fair-play queue" }).click();
    await expect(page.getByRole("row", { name: new RegExp(`@${username}`) })).toContainText(reason);
});
