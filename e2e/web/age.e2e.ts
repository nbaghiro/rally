import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { localDate } from "@rally/rules/calendar";

// The age gate on the web player (product.md 5.2): someone who gives a birth month that makes
// them under 13 is refused an account, told why, and stays refused on this device after a reload.

const CODE_URL = process.env.CODE_URL ?? "http://localhost:19509/mail";
const EMAIL_BASE = process.env.EMAIL_BASE ?? "rally-e2e@example.com";
const SHOTS = join(resolve(import.meta.dirname, "../.."), ".docs/design/web");

test.describe.configure({ timeout: 90_000 });

async function codeFor(email: string): Promise<string> {
    const until = Date.now() + 20_000;
    while (Date.now() < until) {
        const reply = await fetch(`${CODE_URL}/code?email=${encodeURIComponent(email)}`);
        if (reply.status === 200) return ((await reply.json()) as { code: string }).code;
        await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    throw new Error(`No sign-in code arrived for ${email}.`);
}

async function shot(page: Page, name: string): Promise<void> {
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, `${name}.png`), animations: "disabled" });
}

test("refuses an account to someone under 13 @s5.2", async ({ page }) => {
    const email = EMAIL_BASE.replace("@", `+web-age-${Date.now()}@`);
    await page.goto("./");
    await page.getByTestId("welcome-sign-in").click();
    await page.getByTestId("sign-in-email").click();
    await page.getByTestId("sign-in-email-field").fill(email);
    await page.getByTestId("sign-in-send").click();
    await page.getByTestId("sign-in-code").fill(await codeFor(email));

    await expect(page.getByTestId("sign-up-submit")).toBeVisible({ timeout: 20_000 });
    await shot(page, "sign-up");
    // Born this month ten years ago: plausible, so the form takes it, and the server refuses it.
    const today = localDate(Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone);
    const year = Number(today.slice(0, 4)) - 10;
    const month = Number(today.slice(5, 7));
    await page.getByTestId(`sign-up-month-${month}`).click();
    await page.getByTestId("sign-up-year").fill(String(year));
    await page.getByTestId("sign-up-username").fill(`kid_${Date.now().toString(36)}`);
    await expect(page.getByText("That username is free.")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("sign-up-submit").click();

    const blocked = page.getByTestId("age-blocked-screen");
    await expect(blocked).toBeVisible({ timeout: 20_000 });
    await expect(blocked).toContainText("Rally is for players aged 13 and over");
    await expect(blocked).toContainText("We can't create an account for you yet.");
    await shot(page, "age-blocked");

    await page.reload();
    await page.goto("./sign-up");
    await expect(page.getByTestId("age-blocked-screen")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("sign-up-submit")).toHaveCount(0);

    await page.getByRole("button", { name: "Back to the start" }).click();
    await expect(page.getByTestId("welcome-play")).toBeVisible({ timeout: 20_000 });
});
