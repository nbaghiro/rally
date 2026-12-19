import { expect, test, type Page } from "@playwright/test";

// Each sign-in method in the web player (product.md 1.4): email with the code read from the
// email, and Google and Apple by redirect with the one-time handoff back to /play/auth. With the
// stand-ins the codes come from Mailpit through the fakes and the provider pages are the local
// ones. `pnpm e2e:signin` runs this file against Neon with STAND_INS=0, where a person reads the
// code and finishes the provider's page in the visible browser.

const STAND_INS = (process.env.STAND_INS ?? "1") === "1";
const CODE_URL = process.env.CODE_URL ?? "http://localhost:19509/mail";
const EMAIL_BASE = process.env.EMAIL_BASE ?? "rally-e2e@example.com";
const PERSON_MS = 5 * 60_000;

test.describe.configure({ timeout: STAND_INS ? 60_000 : 2 * PERSON_MS });

function freshEmail(tag: string): string {
    return EMAIL_BASE.replace("@", `+web-${tag}-${Date.now()}@`);
}

async function codeFor(email: string): Promise<string> {
    const until = Date.now() + (STAND_INS ? 20_000 : PERSON_MS);
    while (Date.now() < until) {
        const reply = await fetch(`${CODE_URL}/code?email=${encodeURIComponent(email)}`);
        if (reply.status === 200) return ((await reply.json()) as { code: string }).code;
        await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    throw new Error(`No sign-in code arrived for ${email}.`);
}

async function finishProfile(page: Page): Promise<void> {
    await expect(page.getByTestId("sign-up-submit")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("sign-up-month-5").click();
    await page.getByTestId("sign-up-year").fill("1996");
    // Another sign-up can take the suggested name first; then the screen offers free ones.
    const free = page.getByText("That username is free.");
    const taken = page.getByText(/^That username is taken/);
    await expect(free.or(taken)).toBeVisible({ timeout: 20_000 });
    if (await taken.isVisible()) {
        await page.getByRole("button", { name: /^Use / }).first().click();
    }
    await expect(free).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("sign-up-submit").click();
    await expect(page.getByTestId("account-sign-out")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("account-username")).toHaveText(/^@[a-z0-9._]{3,20}$/);
}

async function emailSignIn(page: Page, email: string): Promise<void> {
    await page.getByTestId("sign-in-email").click();
    await page.getByTestId("sign-in-email-field").fill(email);
    await page.getByTestId("sign-in-send").click();
    await expect(page.getByTestId("sign-in-code")).toBeVisible();
    await page.getByTestId("sign-in-code").fill(await codeFor(email));
}

test("signs up and back in with an email code @s1.4", async ({ page }) => {
    const email = freshEmail("email");
    await page.goto("./");
    await page.getByTestId("welcome-sign-in").click();
    await emailSignIn(page, email);
    await finishProfile(page);
    await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();

    await page.getByTestId("account-sign-out").click();
    await page.getByTestId("welcome-sign-in").click();
    await emailSignIn(page, email);
    await expect(page.getByTestId("account-sign-out")).toBeVisible({ timeout: 20_000 });

    await page.reload();
    await expect(page.getByTestId("account-sign-out")).toBeVisible({ timeout: 20_000 });
});

test("refuses a wrong code and says what to do @s1.4", async ({ page }) => {
    test.skip(!STAND_INS, "The stand-in's code is known; Neon's isn't.");
    const email = freshEmail("wrong");
    await page.goto("./");
    await page.getByTestId("welcome-sign-in").click();
    await page.getByTestId("sign-in-email").click();
    await page.getByTestId("sign-in-email-field").fill(email);
    await page.getByTestId("sign-in-send").click();
    const code = await codeFor(email);
    await page.getByTestId("sign-in-code").fill(code === "111111" ? "222222" : "111111");
    await expect(page.getByTestId("notice")).toHaveText(/That code isn't right/);
});

for (const provider of ["Google", "Apple"] as const) {
    test(`signs up with ${provider} by redirect @s1.4`, async ({ page }) => {
        const email = freshEmail(provider.toLowerCase());
        await page.goto("./");
        await page.getByTestId("welcome-sign-in").click();
        await page.getByTestId(`sign-in-${provider.toLowerCase()}`).click();
        if (STAND_INS) {
            await expect(
                page.getByRole("heading", { name: `Test sign-in with ${provider}` }),
            ).toBeVisible();
            await page.getByLabel("Email").fill(email);
            await page.getByRole("button", { name: "Continue" }).click();
        }
        await page.waitForURL(/\/play\/auth\?/, { timeout: STAND_INS ? 20_000 : PERSON_MS });
        await finishProfile(page);
        await expect(page).not.toHaveURL(/handoff=/);
    });
}
