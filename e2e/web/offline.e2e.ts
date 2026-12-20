import { expect, test } from "@playwright/test";

// The web player when the game server can't be reached (product.md 1.2): the page itself has
// loaded, but requests to the Worker's API are refused, so Play a duel says so and stays on the
// welcome screen. Once the server answers again, the same button starts the duel.

test("server unreachable @s1.2", async ({ page }) => {
    await page.goto("./");
    const play = page.getByTestId("welcome-play");
    await expect(play).toBeVisible({ timeout: 30_000 });

    await page.route("**/v1/**", (route) => route.abort("connectionrefused"));
    await play.click();
    await expect(
        page.getByText("We couldn't reach the game server. Check your connection and try again."),
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("welcome-screen")).toBeVisible();

    await page.unroute("**/v1/**");
    await play.click();
    await expect(page.locator('[data-testid="sprint-question"]:visible')).toBeVisible({
        timeout: 60_000,
    });
});
