import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

import { expect, test, type Locator, type Page } from "@playwright/test";

// The web player's first duel with no account (product.md 1.2 and 1.3), by keyboard only: Tab to
// Play a duel, a Sprint ghost duel typed on the hardware keyboard, Tab to Save your rating, then
// an email code, the age gate and a username. No notification permission is asked for.

const CODE_URL = process.env.CODE_URL ?? "http://localhost:19509/mail";
const EMAIL_BASE = process.env.EMAIL_BASE ?? "rally-e2e@example.com";
const SHOTS = join(resolve(import.meta.dirname, "../.."), ".docs/design/web");

test.describe.configure({ timeout: 240_000 });

function answerTo(text: string): string {
    const plain = text.replace(/−/g, "-").replace(/×/g, "*").replace(/÷/g, "/");
    const found = /(-?\d+)\s*([+\-*/])\s*(-?\d+)/.exec(plain);
    if (!found) return "";
    const x = Number(found[1]);
    const y = Number(found[3]);
    const op = found[2];
    return String(op === "+" ? x + y : op === "-" ? x - y : op === "*" ? x * y : x / y);
}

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

// Earlier screens stay mounted under the router's stack, so only the shown copy counts.
function shown(page: Page, testId: string): Locator {
    return page.locator(`[data-testid="${testId}"]:visible`).last();
}

/** Presses Tab until the element with this test id has focus, once the element is shown. */
async function tabTo(page: Page, testId: string): Promise<void> {
    await expect(shown(page, testId)).toBeVisible({ timeout: 20_000 });
    const passed: string[] = [];
    for (let i = 0; i < 60; i++) {
        await page.keyboard.press("Tab");
        const focused = await page.evaluate(
            () => document.activeElement?.getAttribute("data-testid") ?? null,
        );
        if (focused === testId) return;
        passed.push(
            await page.evaluate(() => {
                const e = document.activeElement;
                return `${e?.tagName}:${e?.getAttribute("aria-label")}:${e?.getAttribute("role")}`;
            }),
        );
    }
    throw new Error(`Tab never reached ${testId}; it went ${passed.join(", ")}.`);
}

test("a guest's first duel by keyboard, then Save your rating @s1.2 @s1.3 @s1.4", async ({
    page,
}) => {
    const asked: string[] = [];
    await page.exposeFunction("__rallyPermissionAsked", (name: string) => asked.push(name));
    await page.addInitScript(() => {
        const host = globalThis as unknown as {
            Notification?: { requestPermission: () => Promise<string> };
            __rallyPermissionAsked: (name: string) => void;
        };
        if (host.Notification) {
            host.Notification.requestPermission = () => {
                host.__rallyPermissionAsked("notifications");
                return Promise.resolve("default");
            };
        }
    });

    await page.goto("./");
    await expect(page.getByTestId("welcome-play")).toBeVisible({ timeout: 30_000 });
    await shot(page, "welcome");
    await tabTo(page, "welcome-play");
    await page.keyboard.press("Enter");
    // The ghost search is short; save it for the gallery when it shows.
    const search = shown(page, "matchmaking-screen");
    const searching = await search
        .waitFor({ state: "visible", timeout: 5000 })
        .then(() => true)
        .catch(() => false);
    if (searching) {
        await shot(page, "matchmaking");
    }

    const question = shown(page, "sprint-question");
    await expect(question).toBeVisible({ timeout: 30_000 });
    await expect(shown(page, "duel-scoreboard")).toHaveAttribute("aria-label", /\(ghost\)/);
    // Keys pressed during the countdown are ignored, so answering starts once it's gone.
    await expect(page.locator('[data-testid="duel-countdown"]:visible')).toHaveCount(0, {
        timeout: 20_000,
    });

    const save = shown(page, "results-save");
    let answered = 0;
    let last = "";
    let typedAt = 0;
    let again = 0;
    const until = Date.now() + 150_000;
    let captured = false;
    while (Date.now() < until && !(await save.isVisible())) {
        const text = (await question.textContent({ timeout: 1000 }).catch(() => null)) ?? "";
        const answer = answerTo(text);
        // The same question still showing a while after its answer means the server sent the
        // player back to it, so it's answered again.
        if (!answer || (text === last && Date.now() - typedAt < 3000)) {
            await page.waitForTimeout(100);
            continue;
        }
        // A person's pace, well above the human floor the fair-play checks look for.
        await page.waitForTimeout(700);
        await page.keyboard.type(answer, { delay: 60 });
        if (text === last) again++;
        last = text;
        typedAt = Date.now();
        answered++;
        if (answered === 3 && !captured) {
            captured = true;
            await shot(page, "duel");
        }
    }
    await expect(save).toBeVisible({ timeout: 30_000 });
    expect(answered).toBeGreaterThan(0);
    // The server scored the typed answers: every one, bar one typed as the duel closed and any it
    // sent the player back to answer again.
    const score = (await shown(page, "results-score").textContent()) ?? "";
    const mine = Number(/^(\d+)/.exec(score)?.[1] ?? "0");
    expect(mine, `result ${score} after ${answered} right answers`).toBeGreaterThanOrEqual(
        Math.max(1, answered - 1 - again),
    );
    await shot(page, "results");

    await tabTo(page, "results-save");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("save-rating-screen")).toBeVisible({ timeout: 20_000 });
    await shot(page, "save-rating");
    await tabTo(page, "save-rating-save");
    await page.keyboard.press("Enter");

    const email = EMAIL_BASE.replace("@", `+web-guest-${Date.now()}@`);
    await tabTo(page, "sign-in-email");
    await page.keyboard.press("Enter");
    await tabTo(page, "sign-in-email-field");
    await page.keyboard.type(email);
    await tabTo(page, "sign-in-send");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("sign-in-code")).toBeVisible({ timeout: 20_000 });
    await tabTo(page, "sign-in-code");
    await page.keyboard.type(await codeFor(email));

    await expect(page.getByTestId("sign-up-submit")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("sign-up-month-5").click();
    await page.getByTestId("sign-up-year").fill("1996");
    await page.getByTestId("sign-up-username").fill(`guest_${Date.now().toString(36)}`);
    await expect(page.getByText("That username is free.")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("sign-up-submit").click();
    await expect(page.getByTestId("account-sign-out")).toBeVisible({ timeout: 20_000 });
    await shot(page, "account");

    // The ghost duel became the account's first rated Sprint game.
    const jwt = await page.evaluate(async () => {
        const session = localStorage.getItem("rally.session");
        const reply = await fetch("/v1/auth/refresh", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ session }),
        });
        return ((await reply.json()) as { jwt: string }).jwt;
    });
    const history = await page.request.get("../v1/history?rated=true", {
        headers: { authorization: `Bearer ${jwt}` },
    });
    expect(history.status()).toBe(200);
    const page1 = (await history.json()) as { items: { mode: string; ghost: boolean }[] };
    expect(page1.items).toEqual([expect.objectContaining({ mode: "sprint", ghost: true })]);
    expect(asked).toEqual([]);
});
