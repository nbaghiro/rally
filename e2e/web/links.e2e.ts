import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

import { expect, test, type Page } from "@playwright/test";

// Room, challenge and daily links opened without the app (product.md 1.5): rally.app/r/CODE,
// /u/name (where a friend can add or challenge you) and /d/N land on the link page with the code
// or name in large type, the store buttons and the browser as the other way in. Links into the
// web player for parts that live in the app say so and offer a ghost duel or the app instead.

const SHOTS = join(resolve(import.meta.dirname, "../.."), ".docs/design/web");

async function shot(page: Page, name: string): Promise<void> {
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, `${name}.png`), animations: "disabled" });
}

const LINKS = [
    { path: "/r/kq7m2p", kind: "Room code", name: "KQ7M2P", help: /enter this code/, shot: "room" },
    {
        path: "/u/amara_o",
        kind: "Player",
        name: "amara_o",
        help: /add them as a friend or challenge them to a duel/,
        shot: "challenge",
    },
    {
        path: "/d/214",
        kind: "Daily puzzle",
        name: "Daily No. 214",
        help: /same daily/,
        shot: "daily",
    },
] as const;

for (const link of LINKS) {
    test(`${link.path} offers the app or the browser @s1.5`, async ({ page }) => {
        await page.route(/^https:\/\/(apps\.apple\.com|play\.google\.com)\//, (route) =>
            route.fulfill({ status: 200, body: "store" }),
        );
        const reply = await page.goto(link.path);
        expect(reply?.status()).toBe(200);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(link.name);
        await expect(page.locator('[data-link="kind"]')).toHaveText(link.kind);
        await expect(page.locator('[data-link="help"]')).toHaveText(link.help);
        await expect(page).toHaveTitle(`${link.name} · Rally`);
        await shot(page, `link-${link.shot}`);

        const download = page.locator("#download");
        const play = download.getByRole("link", { name: "Google Play" });
        await expect(play).toHaveAttribute(
            "href",
            /^https:\/\/play\.google\.com\/store\/apps\/details\?id=[a-z.]+$/,
        );
        await download.getByRole("link", { name: /Play in your browser/ }).click();
        await expect(page).toHaveURL(/\/play\/$/);
        await expect(page.getByTestId("welcome-play")).toBeVisible({ timeout: 30_000 });
    });
}

test("a link Rally doesn't make is not found @s1.5", async ({ page }) => {
    // O and 0 aren't in the room code alphabet, and a daily number starts at 1.
    for (const path of ["/r/OOOOOO", "/r/KQ7", "/d/0", "/u/A"]) {
        const reply = await page.goto(path);
        expect(reply?.status(), path).toBe(404);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText("This page isn't here");
    }
});

for (const path of ["r/KQ7M2P", "room/KQ7M2P", "challenge", "lobby"]) {
    test(`/play/${path} in the browser points to the app or a ghost duel @s1.5 @s1.2`, async ({
        page,
        context,
    }) => {
        await context.route(/^https:\/\/rally\.app\//, (route) =>
            route.fulfill({ status: 200, contentType: "text/html", body: "<h1>Rally</h1>" }),
        );
        await page.goto(path);
        const screen = page.getByTestId("app-only-screen");
        await expect(screen).toBeVisible({ timeout: 30_000 });
        await expect(screen).toContainText("This part of Rally is in the app");
        if (path === "challenge") await shot(page, "app-only");

        const opened = context.waitForEvent("page");
        await page.getByTestId("app-only-get-app").click();
        const store = await opened;
        expect(store.url()).toMatch(/^https:\/\/rally\.app\/?/);
        await store.close();

        await page.getByTestId("app-only-play").click();
        await expect(page).toHaveURL(/\/play\/search/);
    });
}
