import { expect, test } from "@playwright/test";

// When the web player can't be reached, the home page's hero swaps its browser button for the
// store buttons (product.md 1.1). The Worker's API is cut off for the page; the page itself still
// comes from the same server.

test("the hero offers the store buttons while the web player is down @s1.1", async ({ page }) => {
    await page.route("**/v1/**", (route) => route.abort("connectionrefused"));
    await page.goto("/");
    const hero = page.locator("[data-hero]");
    await expect(hero.getByRole("status")).toHaveText(
        "The browser duel is unavailable right now. You can play in the app.",
    );
    await expect(hero.getByRole("link", { name: "Play a duel in your browser" })).toBeHidden();
    await expect(hero.getByRole("link", { name: /Google Play/ })).toBeVisible();
});

test("the hero keeps the browser button while the web player is up @s1.1", async ({ page }) => {
    await page.goto("/");
    const hero = page.locator("[data-hero]");
    await expect(hero.getByRole("link", { name: "Play a duel in your browser" })).toBeVisible();
    // The check has had time to answer and found the player up.
    await page.waitForLoadState("networkidle");
    await expect(hero.getByRole("status")).toBeHidden();
});
