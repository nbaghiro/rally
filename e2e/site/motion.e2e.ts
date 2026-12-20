import { expect, test, type Page } from "@playwright/test";

// The home page runs every animation from the approved design in .scratchpad/rally (index.html
// and shared.css), found by computed animation name while a visitor scrolls through it, and
// under reduced motion none of them runs (product.md 5.1).

const DESIGN = [
    // index.html
    "bob",
    "dash",
    "fl",
    "inl",
    "inr",
    "lp",
    "marker",
    "pop",
    "qs",
    "run",
    "sweep",
    "vsin",
    // shared.css
    "blink",
    "flip",
    "hot",
    "segin",
    "shake",
    "zoomin",
];

/** Animation names in use right now, on elements and their ::before and ::after. */
function inUse(page: Page): Promise<string[]> {
    return page.evaluate(() => {
        const names = new Set<string>();
        for (const element of document.querySelectorAll("*")) {
            for (const pseudo of [null, "::before", "::after"]) {
                const value = getComputedStyle(element, pseudo).animationName;
                for (const name of value.split(",")) {
                    if (name.trim() && name.trim() !== "none") names.add(name.trim());
                }
            }
        }
        return [...names];
    });
}

/** Scrolls the page top to bottom and back, gathering the names seen and the ones that started. */
async function tour(page: Page): Promise<Set<string>> {
    const seen = new Set<string>();
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y <= height; y += 400) {
        await page.evaluate((top) => window.scrollTo(0, top), y);
        await page.waitForTimeout(150);
        for (const name of await inUse(page)) seen.add(name);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(3000);
    for (const name of await inUse(page)) seen.add(name);
    const started = await page.evaluate(
        () => (window as unknown as { __started: string[] }).__started,
    );
    for (const name of started) seen.add(name);
    return seen;
}

test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
        const host = window as unknown as { __started: string[] };
        host.__started = [];
        document.addEventListener(
            "animationstart",
            (event) => host.__started.push(event.animationName),
            true,
        );
    });
});

test("the design's animations run on the home page @s1.1", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "networkidle" });
    const seen = await tour(page);
    // A wrong answer in the hero duel shakes; it comes at random, so show one.
    await page.evaluate(() => document.querySelector(".d-ans")?.classList.add("bad"));
    for (const name of await inUse(page)) seen.add(name);
    const missing = DESIGN.filter((name) => !seen.has(name));
    expect(missing).toEqual([]);
});

test("nothing animates under reduced motion @s1.1", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "networkidle" });
    const seen = await tour(page);
    await page.evaluate(() => document.querySelector(".d-ans")?.classList.add("bad"));
    for (const name of await inUse(page)) seen.add(name);
    expect([...seen]).toEqual([]);
    const running = await page.evaluate(
        () => document.getAnimations().filter((a) => a.playState === "running").length,
    );
    expect(running).toBe(0);
    // The still frame keeps the content: the hero duel shows its question and both scores.
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator(".d-ans").first()).toBeVisible();
});

test("the step two race holds at 13 to 11 under reduced motion @s1.1", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto("/", { waitUntil: "networkidle" });
    const lanes = await page.evaluate(() =>
        [".race.you", ".race.opp"].map((lane) =>
            [...document.querySelectorAll(`${lane} i`)].map(
                (el) => getComputedStyle(el, "::after").opacity,
            ),
        ),
    );
    const expected = (on: number) => Array.from({ length: 20 }, (_, i) => (i < on ? "1" : "0"));
    expect(lanes).toEqual([expected(13), expected(11)]);
});

test("the link page's heading animates and holds still under reduced motion @s1.1", async ({
    page,
}) => {
    await page.goto("/r/KQ7M2P");
    expect(await inUse(page)).toContain("zoomin");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.reload();
    expect(await inUse(page)).toEqual([]);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("KQ7M2P");
});

test("sections reveal once as they come into view, and the rating chart and bars play @s1.1", async ({
    page,
}) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "networkidle" });
    const first = page.locator("#ratings .reveal").first();
    expect(await first.evaluate((el) => getComputedStyle(el).opacity)).toBe("0");
    await first.scrollIntoViewIfNeeded();
    await expect(first).toHaveClass(/\bin\b/);
    await page.waitForTimeout(2300);
    const state = await page.evaluate(() => ({
        hidden: [...document.querySelectorAll("#ratings .reveal")].filter(
            (el) => el.classList.contains("in") && getComputedStyle(el).opacity !== "1",
        ).length,
        line: getComputedStyle(document.querySelector(".chart .line") as Element).strokeDashoffset,
        bars: [...document.querySelectorAll(".brow .bar i")].map(
            (el) => (el as HTMLElement).getBoundingClientRect().width,
        ),
    }));
    expect(state.hidden).toBe(0);
    expect(state.line).toBe("0px");
    expect(state.bars.length).toBeGreaterThan(0);
    for (const width of state.bars) expect(width).toBeGreaterThan(0);
    // Scrolling away and back doesn't play it again.
    await page.evaluate(() => window.scrollTo(0, 0));
    await first.scrollIntoViewIfNeeded();
    expect(await first.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
});

test.describe("without script", () => {
    test.use({ javaScriptEnabled: false });

    test("every section is visible @s1.1", async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto("/");
        const hidden = await page.evaluate(
            () =>
                [...document.querySelectorAll(".reveal")].filter(
                    (el) => getComputedStyle(el).opacity !== "1",
                ).length,
        );
        expect(hidden).toBe(0);
    });
});
