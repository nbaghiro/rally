import { expect, test } from "@playwright/test";

import type { Driver } from "@rally/db/driver";

import {
    adminCall,
    runTag,
    seedPlayer,
    seedStaff,
    signIn,
    signedIn,
    stackDatabase,
    type Staff,
} from "./console.ts";

// The admin console's gate and pages by role (product.md 6.2): each role signs in through the
// Access stand-in and sees only the pages it may use, anyone off the staff list is refused, a
// page or route outside a role is refused by the console and by the API, players are found by
// username or id with email hidden from roles that don't see it, and queue health shows what
// the API reports.

let db: Driver;
let staff: Staff;
let tag: string;
let player: { id: string; username: string };

test.beforeAll(async () => {
    db = stackDatabase();
    tag = runTag();
    staff = await seedStaff(db, tag);
    const username = `look_${tag}`.slice(0, 20);
    player = { id: (await seedPlayer(db, username)).id, username };
});

test.afterAll(async () => {
    await db.close();
});

const PAGES = {
    support: ["Players", "Queue health"],
    moderator: ["Players", "Reports", "Queue health"],
    reviewer: ["Players", "Fair-play queue", "Reports", "Queue health"],
    admin: ["Players", "Fair-play queue", "Reports", "Daily schedule", "Queue health", "Config"],
} as const;

for (const role of ["support", "moderator", "reviewer", "admin"] as const) {
    test(`${role} signs in and sees only their pages @s6.2`, async ({ page }) => {
        await signedIn(page, staff[role]);
        await expect(page.locator(".who")).toContainText(
            {
                support: "Support",
                moderator: "Moderator",
                reviewer: "Fair-play reviewer",
                admin: "Admin",
            }[role],
        );
        await expect(page.locator(".who")).toContainText("Local stand-ins");
        const nav = page.getByRole("navigation", { name: "Admin" });
        await expect(nav.getByRole("link")).toHaveText([...PAGES[role]]);

        if (role !== "admin") {
            await page.goto("/#/config");
            await expect(page.getByRole("heading", { name: "Config" })).toBeVisible();
            await expect(page.getByText("Your role can't open this page.")).toBeVisible();
            const refused = await adminCall(page, "GET", "/v1/admin/config");
            expect(refused.status).toBe(403);
        }

        await page.getByRole("button", { name: "Sign out" }).click();
        await expect(page.getByRole("heading", { name: "Sign in to Rally admin" })).toBeVisible();
    });
}

test("someone off the staff list is refused @s6.2", async ({ page }) => {
    await signIn(page, `visitor.${tag}@rally.test`);
    await expect(page.getByRole("alert")).toHaveText(
        "You're signed in, but this email isn't on the staff list.",
    );
    await expect(page.getByRole("navigation")).toHaveCount(0);
    const refused = await adminCall(page, "GET", "/v1/admin/players?q=a");
    expect(refused).toEqual({ status: 403, code: "forbidden" });

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByRole("heading", { name: "Sign in to Rally admin" })).toBeVisible();
});

test("says when the API can't be reached @s6.2", async ({ page }) => {
    await page.route("**/v1/health", (route) => route.abort());
    await page.goto("/");
    await expect(page.getByRole("alert")).toHaveText(
        "The API could not be reached. Check that the Worker is running, then reload.",
    );
    await page.unroute("**/v1/health");
    await page.getByRole("button", { name: "Reload" }).click();
    await expect(page.getByRole("heading", { name: "Sign in to Rally admin" })).toBeVisible();
});

test("a role is refused actions outside it, even when called directly @s6.2", async ({ page }) => {
    await signedIn(page, staff.support);
    const hold = await adminCall(page, "POST", "/v1/admin/actions", {
        type: "hold",
        playerId: player.id,
        reason: "Support trying a reviewer's action",
    });
    expect(hold).toEqual({ status: 403, code: "forbidden" });
    const holds = await adminCall(page, "GET", "/v1/admin/holds");
    expect(holds.status).toBe(403);

    const noToken = await page.evaluate(async () => (await fetch("/v1/admin/me")).status);
    expect(noToken).toBe(401);
});

test("finds a player by username and id, with email hidden from a moderator @s6.2", async ({
    page,
}) => {
    await signedIn(page, staff.moderator);
    const search = page.getByRole("search");
    await search.getByRole("textbox").fill(player.username);
    await search.getByRole("button", { name: "Find" }).click();
    const row = page.getByRole("row", { name: new RegExp(player.username) });
    await expect(row).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Email" })).toHaveCount(0);
    await row.getByRole("link").click();

    await expect(page.getByRole("heading", { name: `@${player.username}` })).toBeVisible();
    await expect(page.getByText("Hidden for your role")).toBeVisible();
    const ratings = page.locator(".panel", { has: page.getByRole("heading", { name: "Ratings" }) });
    await expect(ratings).toContainText("Sprint");
    await expect(ratings).toContainText("12");
    const matches = page.locator(".panel", {
        has: page.getByRole("heading", { name: "Recent matches" }),
    });
    await expect(matches.getByRole("row")).toHaveCount(13);

    await page.goto("/#/players");
    await search.getByRole("textbox").fill(player.id);
    await search.getByRole("button", { name: "Find" }).click();
    await expect(page).toHaveURL(new RegExp(`#/players/${player.id}$`));
    await expect(page.getByRole("heading", { name: `@${player.username}` })).toBeVisible();

    await page.goto("/#/players");
    await search.getByRole("textbox").fill(`nobody_${tag}`.slice(0, 20));
    await search.getByRole("button", { name: "Find" }).click();
    await expect(page.getByText("No player matches that.")).toBeVisible();
});

test("queue health shows what the API reports @s6.2", async ({ page }) => {
    await signedIn(page, staff.support);
    await page.getByRole("link", { name: "Queue health" }).click();
    await expect(page.getByRole("heading", { name: "Queue health" })).toBeVisible();
    for (const heading of ["Searching now", "Rated games, last hour", "Duels running"]) {
        await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    }
    const reply = await page.evaluate(async () => {
        const token = sessionStorage.getItem("rally.admin.access") ?? "";
        const res = await fetch("/v1/admin/queues", {
            headers: { "cf-access-jwt-assertion": token },
        });
        return (await res.json()) as {
            searching: unknown[];
            share: { mode: string; games: number }[];
            duels: unknown[];
        };
    });
    if (reply.searching.length === 0) {
        await expect(page.getByText("Nobody is searching right now.")).toBeVisible();
    }
    if (reply.duels.length === 0) {
        await expect(page.getByText("No duels are running.")).toBeVisible();
    }
    const share = page.locator(".panel", {
        has: page.getByRole("heading", { name: "Rated games, last hour" }),
    });
    for (const row of reply.share) {
        await expect(share.getByRole("row", { name: new RegExp(row.mode, "i") })).toContainText(
            String(row.games),
        );
    }
});
