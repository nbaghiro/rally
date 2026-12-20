import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Every page of the site (product.md 1.1) at a phone, a tablet and a desktop width: it loads with
// no console errors or failed requests, nothing scrolls sideways, axe finds nothing serious or
// critical, and a full-page capture goes to .docs/design/site for review. Text contrast is checked
// on its own against WCAG AA, listing each colour pair that falls short.

const SHOTS = join(resolve(import.meta.dirname, "../.."), ".docs/design/site");

const PAGES = [
    { path: "/", name: "home", status: 200 },
    { path: "/support/", name: "support", status: 200 },
    { path: "/fair-play/", name: "fair-play", status: 200 },
    { path: "/community/", name: "community", status: 200 },
    { path: "/privacy/", name: "privacy", status: 200 },
    { path: "/terms/", name: "terms", status: 200 },
    { path: "/delete-account/", name: "delete-account", status: 200 },
    { path: "/credits/", name: "credits", status: 200 },
    { path: "/r/KQ7M2P", name: "room-link", status: 200 },
    { path: "/u/amara_o", name: "profile-link", status: 200 },
    { path: "/d/214", name: "daily-link", status: 200 },
    { path: "/no-such-page/", name: "not-found", status: 404 },
] as const;

const WIDTHS = [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
] as const;

/** Collects console errors, uncaught exceptions and failed requests from the moment it's called. */
function watch(page: Page, expected: string): string[] {
    const problems: string[] = [];
    page.on("console", (message) => {
        if (message.type() !== "error") return;
        // Failed loads are judged by the response handler below, which knows the page's own 404.
        if (message.text().startsWith("Failed to load resource")) return;
        problems.push(`console: ${message.text()} (${message.location().url})`);
    });
    page.on("pageerror", (error) => problems.push(`exception: ${error.message}`));
    page.on("requestfailed", (request) =>
        problems.push(`request failed: ${request.url()} ${request.failure()?.errorText ?? ""}`),
    );
    page.on("response", (response) => {
        const url = new URL(response.url());
        if (response.status() >= 400 && url.pathname !== new URL(expected, url).pathname) {
            problems.push(`${response.status()} for ${response.url()}`);
        }
    });
    return problems;
}

for (const viewport of WIDTHS) {
    test.describe(`at ${viewport.width} px @s1.1`, () => {
        test.use({ viewport });

        for (const entry of PAGES) {
            test(`${entry.name} loads cleanly, fits and passes axe`, async ({ page }) => {
                const problems = watch(page, entry.path);
                const reply = await page.goto(entry.path, { waitUntil: "networkidle" });
                expect(reply?.status()).toBe(entry.status);
                await page.evaluate(() => document.fonts.ready);
                await expect(page.locator("h1").first()).toBeVisible();

                // Decorative tracks may run past the edge under overflow clipping; what matters is
                // whether the visitor can scroll the page sideways.
                const scrolled = await page.evaluate(() => {
                    window.scrollTo(10_000, 0);
                    const x = window.scrollX;
                    window.scrollTo(0, 0);
                    return x;
                });
                expect(scrolled, "the page scrolls sideways").toBe(0);

                // Contrast has its own test below, so a palette question doesn't hide other faults.
                const axe = await new AxeBuilder({ page })
                    .disableRules(["color-contrast"])
                    .analyze();
                const serious = axe.violations
                    .filter((v) => v.impact === "serious" || v.impact === "critical")
                    .map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target).join(", ")})`);
                expect(serious).toEqual([]);

                // Policy lists keep each item's bold label, links and text in one flow of lines.
                const brokenLists = await page.evaluate(() =>
                    [...document.querySelectorAll(".doc li")]
                        .filter((li) => {
                            const range = document.createRange();
                            range.selectNodeContents(li);
                            const lines = new Set(
                                [...range.getClientRects()].map((rect) => Math.round(rect.top)),
                            ).size;
                            const words = (li.textContent ?? "").trim().split(/\s+/).length;
                            const width = li.getBoundingClientRect().width;
                            // A line of this column holds at least one word per 60 px.
                            return lines > Math.ceil(words / Math.max(1, width / 60)) + 1;
                        })
                        .map((li) => li.textContent?.trim().slice(0, 40)),
                );
                expect(brokenLists, "list items broken into narrow columns").toEqual([]);

                // Sections reveal as they scroll into view, so the capture scrolls to each first.
                for (const section of await page.locator(".reveal").all()) {
                    await section.scrollIntoViewIfNeeded();
                    await expect(section).toHaveClass(/\bin\b/);
                }
                await page.evaluate(() => window.scrollTo(0, 0));
                await expect(page.locator(".reveal:not(.in)")).toHaveCount(0);

                mkdirSync(SHOTS, { recursive: true });
                await page.screenshot({
                    path: join(SHOTS, `${entry.name}-${viewport.width}.png`),
                    fullPage: true,
                    animations: "disabled",
                });
                expect(problems).toEqual([]);
            });
        }
    });
}

test.describe("text contrast @s1.1", () => {
    // The hero's demo duel presses keys all the time, and a key caught mid-press is between its
    // two colours for a tenth of a second. Under reduced motion it holds still, so axe measures
    // the colours a reader actually sees.
    test.use({ reducedMotion: "reduce" });
    for (const entry of PAGES) {
        test(`${entry.name} meets WCAG AA contrast`, async ({ page }) => {
            await page.goto(entry.path, { waitUntil: "networkidle" });
            const axe = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
            const pairs = new Set<string>();
            for (const violation of axe.violations) {
                for (const node of violation.nodes) {
                    const data = node.any[0]?.data as
                        { fgColor?: string; bgColor?: string; contrastRatio?: number } | undefined;
                    pairs.add(`${data?.fgColor} on ${data?.bgColor} (${data?.contrastRatio}:1)`);
                }
            }
            expect([...pairs]).toEqual([]);
        });
    }
});

test("the nav keeps each label on one line at tablet widths @s1.1", async ({ page }) => {
    for (const width of [768, 820, 900, 1024]) {
        await page.setViewportSize({ width, height: 1024 });
        await page.goto("/");
        const wrapped = await page.evaluate(() =>
            [...document.querySelectorAll(".nav .links a, .nav .right a")]
                .filter((el) => getComputedStyle(el).display !== "none")
                .filter((el) => {
                    const range = document.createRange();
                    range.selectNodeContents(el);
                    const rows = new Set(
                        [...range.getClientRects()].map((rect) => Math.round(rect.top)),
                    );
                    return rows.size > 1;
                })
                .map((el) => el.textContent?.trim()),
        );
        expect(wrapped, `at ${width} px`).toEqual([]);
        const right = await page.evaluate(() =>
            Math.max(
                ...[...document.querySelectorAll(".nav .wrap > *")].map(
                    (el) => el.getBoundingClientRect().right,
                ),
            ),
        );
        expect(right, `at ${width} px`).toBeLessThanOrEqual(width);
    }
});
