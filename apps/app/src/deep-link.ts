import { siteUrl } from "@rally/brand/product";
import { RoomCode } from "@rally/contract/primitives";

/**
 * Invite, challenge, room, daily and sign-in links (product.md 1.5). Universal Links and App Links
 * (`https://rally.app/r/KQ7M2P`) and the scheme (`rally://auth?handoff=…`) both become an app
 * path here, and a link to something that needs an account goes through Save your rating first,
 * with the path kept so it opens once the player is signed in. There is no deferred deep linking:
 * a player who installs from a link types the room code on the welcome screen instead.
 */

export type Who = "loading" | "out" | "guest" | "profile" | "in";
export type Needs = "none" | "player" | "account";

const ACCOUNT_PREFIXES = ["/r/", "/room/", "/u/"];
const ACCOUNT_EXACT = new Set(["/challenge", "/rooms", "/add-friend", "/friend-requests"]);
const PLAYER_PREFIXES = ["/d/"];

/** What a path asks of the player: nothing, a guest or an account. */
export function needsFor(path: string): Needs {
    const bare = path.split("?")[0] ?? path;
    if (ACCOUNT_EXACT.has(bare) || ACCOUNT_PREFIXES.some((prefix) => bare.startsWith(prefix))) {
        return "account";
    }
    if (PLAYER_PREFIXES.some((prefix) => bare.startsWith(prefix))) return "player";
    return "none";
}

/** A room code as typed or linked: upper case, spaces and dashes dropped, or null if invalid. */
export function roomCode(text: string): string | null {
    const code = text.replace(/[\s-]/g, "").toUpperCase();
    return RoomCode.safeParse(code).success ? code : null;
}

/**
 * The app path a link opens, or null when the link isn't Rally's (the development client's own
 * links, another site). The web player's `/play` prefix is dropped, and room codes are read the
 * way the join screen reads them.
 */
export function readLink(url: string, site: string): string | null {
    let parsed: URL;
    try {
        parsed = new URL(url, "rally:///");
    } catch {
        return null;
    }
    let path: string;
    if (parsed.protocol === "rally:") {
        // `rally://auth?x` puts "auth" in the host; `rally:///dev` leaves the host empty.
        path = `/${parsed.host}${parsed.pathname}`.replace(/\/{2,}/g, "/");
    } else if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        if (parsed.host !== new URL(site).host) return null;
        path = parsed.pathname.replace(/^\/play(?=\/|$)/, "") || "/";
    } else {
        return null;
    }
    if (path.length > 1) path = path.replace(/\/+$/, "");
    const room = /^\/r\/([^/]+)$/.exec(path);
    if (room?.[1]) {
        const code = roomCode(decodeURIComponent(room[1]));
        path = code ? `/r/${code}` : "/join";
    }
    return `${path}${parsed.search}`;
}

/** The app path a tapped push opens, from its `data.url` (`rally:///challenge?id=…`). */
export function pushPath(data: unknown, site: string): string | null {
    if (typeof data !== "object" || data === null || !("url" in data)) return null;
    return typeof data.url === "string" ? readLink(data.url, site) : null;
}

/** Where a path goes for the player as they are now. */
export function routeFor(path: string, who: Who): string {
    const needs = needsFor(path);
    if (needs === "none") return path;
    if (who === "loading") return `/?next=${encodeURIComponent(path)}`;
    if (who === "profile") return "/sign-up";
    if (needs === "player") return who === "out" ? `/?next=${encodeURIComponent(path)}` : path;
    if (who === "in") return path;
    const room = /^\/r\/([^/?]+)/.exec(path);
    const query = new URLSearchParams({ next: path });
    if (room?.[1]) query.set("room", room[1]);
    return `/save?${query.toString()}`;
}

// The path to open after signing in, kept while the player goes through sign-in and sign-up.

let afterSignIn: string | null = null;

export function rememberNext(path: string | null | undefined): void {
    afterSignIn = path && path.startsWith("/") && !path.startsWith("//") ? path : null;
}

export function takeNext(): string | null {
    const next = afterSignIn;
    afterSignIn = null;
    return next;
}

// A link opened during a duel waits until the player leaves the result (product.md 1.5).

let duelOnScreen: string | null = null;
let waiting: string | null = null;

/** The duel on screen (`/duel/:id`), or null once it has gone. */
export function duelShowing(path: string | null): void {
    duelOnScreen = path;
}

/** Keeps a link that arrives mid-duel and returns the duel's path to stay on, or null. */
export function holdDuringDuel(path: string): string | null {
    if (!duelOnScreen || path === duelOnScreen) return null;
    waiting = path;
    return duelOnScreen;
}

/** The link that waited for the duel to end, once. */
export function takeWaiting(): string | null {
    const next = waiting;
    waiting = null;
    return next;
}

export const SITE = siteUrl(process.env.EXPO_PUBLIC_SITE_URL);
