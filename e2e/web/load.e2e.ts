import { expect, test } from "@playwright/test";

// The web player's first load from a cold cache under Chrome's network and CPU throttling: the
// time until Play a duel is shown, first contentful paint and the bytes sent. The numbers are
// printed for .docs/decisions.md; the test fails if the fast 4G load passes the budget there.

const PROFILES = [
    { name: "fast 4G, 4x CPU", latency: 60, downKbps: 9_000, upKbps: 1_500, cpu: 4, budget: 4_000 },
    { name: "slow 4G, 4x CPU", latency: 150, downKbps: 1_600, upKbps: 750, cpu: 4, budget: null },
] as const;

test.describe.configure({ mode: "serial", timeout: 180_000 });

for (const profile of PROFILES) {
    test(`first load on ${profile.name} @s1.2`, async ({ page, context }) => {
        const cdp = await context.newCDPSession(page);
        await cdp.send("Network.enable");
        await cdp.send("Network.clearBrowserCache");
        await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
        await cdp.send("Network.emulateNetworkConditions", {
            offline: false,
            latency: profile.latency,
            downloadThroughput: (profile.downKbps * 1024) / 8,
            uploadThroughput: (profile.upKbps * 1024) / 8,
        });
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: profile.cpu });
        const kinds = new Map<string, string>();
        let bytes = 0;
        let script = 0;
        cdp.on("Network.responseReceived", (e) => kinds.set(e.requestId, e.type));
        cdp.on("Network.loadingFinished", (e) => {
            bytes += e.encodedDataLength;
            if (kinds.get(e.requestId) === "Script") script += e.encodedDataLength;
        });

        const started = Date.now();
        await page.goto("./", { waitUntil: "commit" });
        await expect(page.getByTestId("welcome-play")).toBeVisible({ timeout: 120_000 });
        const shown = Date.now() - started;
        await page.waitForLoadState("networkidle");
        const fcp = await page.evaluate(
            () => performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? null,
        );
        process.stdout.write(
            `load ${profile.name}: Play a duel shown at ${shown} ms, first contentful paint ` +
                `${fcp === null ? "not recorded" : `${Math.round(fcp)} ms`}, ` +
                `${Math.round(bytes / 1024)} KB sent (${Math.round(script / 1024)} KB of script)\n`,
        );
        if (profile.budget !== null) expect(shown).toBeLessThan(profile.budget);
    });
}
