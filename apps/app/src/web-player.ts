/**
 * What the web player offers in v1 (product.md 1.2): one guest ghost duel and its result, more
 * unrated ghost duels and practice, signing in and up, and the account page. Everything else is
 * in the apps; on the web those routes show the "in the app" screen instead.
 */
const EXACT = new Set([
    "/",
    "/sign-in",
    "/sign-in-email",
    "/sign-up",
    "/auth",
    "/save",
    "/search",
    "/pace",
    "/practice",
    "/dev",
]);

const PREFIXES = ["/duel/", "/results/", "/drill/"];

/** True when the web player in v1 shows this path, with or without the `/play` base. */
export function webAllows(pathname: string): boolean {
    const bare = pathname.replace(/^\/play(?=\/|$)/, "") || "/";
    const path = bare.length > 1 ? bare.replace(/\/+$/, "") : bare;
    return EXACT.has(path) || PREFIXES.some((prefix) => path.startsWith(prefix));
}
