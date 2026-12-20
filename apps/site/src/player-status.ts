/**
 * Checks the web player once the home page loads (product.md 1.1). If the Worker's health or its
 * config doesn't answer within a few seconds, the hero's browser button gives way to the store
 * buttons. The page itself is static, so it still loads while the player is down.
 */
const TIMEOUT_MS = 5000;

export async function webPlayerUp(fetcher: typeof fetch = fetch): Promise<boolean> {
    try {
        const [health, config] = await Promise.all([
            fetcher("/v1/health", { signal: AbortSignal.timeout(TIMEOUT_MS) }),
            fetcher("/v1/config", { signal: AbortSignal.timeout(TIMEOUT_MS) }),
        ]);
        if (!health.ok || !config.ok) return false;
        const body: unknown = await health.json();
        return typeof body === "object" && body !== null && "ok" in body && body.ok === true;
    } catch {
        return false;
    }
}

export function checkWebPlayer(hero: HTMLElement): void {
    webPlayerUp()
        .then((up) => {
            if (up) return;
            hero.dataset.player = "down";
            hero.querySelector<HTMLElement>("[data-part=player-down]")?.removeAttribute("hidden");
        })
        .catch(() => undefined);
}
