import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { expect, test } from "@playwright/test";

// The store listings in .docs/store (product.md 6.1) against the stores' limits and against the
// code: what the privacy answers declare must be what the schema, the analytics events and the
// app's SDKs collect. Reads files only, so it needs no stack and opens no browser.

const ROOT = resolve(import.meta.dirname, "../..");
const STORE = join(ROOT, ".docs/store");
const GALLERY = process.env.GALLERY_DIR ?? join(ROOT, ".docs/design");
const SHOTS = process.env.STORE_SCREENSHOTS_DIR ?? join(STORE, "screenshots");

function read(path: string): string {
    return readFileSync(join(ROOT, path), "utf8");
}

const DOCS = {
    apple: read(".docs/store/app-store.md"),
    play: read(".docs/store/google-play.md"),
    shots: read(".docs/store/screenshots.md"),
    video: read(".docs/store/preview-video.md"),
};

/** The text of each `<!-- field: id -->` block, across both listing files. */
function fields(): Map<string, string> {
    const found = new Map<string, string>();
    for (const doc of [DOCS.apple, DOCS.play]) {
        for (const match of doc.matchAll(/<!-- field: ([\w.-]+) -->\n```text\n([\s\S]*?)\n```/g)) {
            const [, id, text] = match;
            if (id === undefined || text === undefined) continue;
            if (found.has(id)) throw new Error(`The field ${id} appears twice.`);
            found.set(id, text);
        }
    }
    return found;
}

type Limit = { chars?: number; bytes?: number; lines?: number; lineChars?: number };

/** Every required field and the store's limit for it. */
const LIMITS: Record<string, Limit> = {
    "appstore.name.en-US": { chars: 30 },
    "appstore.name.en-GB": { chars: 30 },
    "appstore.subtitle": { chars: 30 },
    "appstore.keywords.en-US": { bytes: 100 },
    "appstore.keywords.en-GB": { bytes: 100 },
    "appstore.promo": { chars: 170 },
    "appstore.description.en-US": { chars: 4000 },
    "appstore.description.en-GB": { chars: 4000 },
    "appstore.iap.yearly.name": { chars: 30 },
    "appstore.iap.yearly.description": { chars: 45 },
    "appstore.iap.monthly.name": { chars: 30 },
    "appstore.iap.monthly.description": { chars: 45 },
    "appstore.review-notes": { chars: 4000 },
    "play.title.en-US": { chars: 30 },
    "play.title.en-GB": { chars: 30 },
    "play.short": { chars: 80 },
    "play.full.en-US": { chars: 4000 },
    "play.full.en-GB": { chars: 4000 },
    "play.sub.yearly.name": { chars: 55 },
    "play.sub.monthly.name": { chars: 55 },
    "play.sub.benefits": { lines: 4, lineChars: 40 },
    "play.access": {},
};

/** Personal data a column holds, by the App Store key that declares it, or null for none. */
type Key =
    | "email"
    | "user-id"
    | "device-id"
    | "coarse-location"
    | "gameplay"
    | "other-content"
    | "other-data"
    | "purchases"
    | "product-interaction"
    | "crash-data"
    | "performance-data";

const G: Key = "gameplay";
const U: Key = "user-id";

/**
 * Every column in the schema. null means the column holds nothing collected from the player:
 * server-made content, staff records, timestamps of rows or preferences. A new column fails the
 * test until it's added here, and declared in the listings when it's personal.
 */
const COLUMNS: Record<string, Record<string, Key | null>> = {
    players: {
        id: U,
        username: U,
        born: "other-data",
        country: "coarse-location",
        timezone: "coarse-location",
        settings: null,
        created_at: null,
        signed_up_at: null,
        deleted_at: null,
    },
    names: { username: U, player_id: U, released_at: null },
    devices: {
        id: "device-id",
        player_id: U,
        platform: null,
        push_token: "device-id",
        version: null,
        integrity: "device-id",
        seen_at: null,
    },
    matches: {
        id: G,
        mode: G,
        kind: G,
        rated: G,
        seed: G,
        generator: G,
        settings: G,
        room: G,
        colo: G,
        started_at: G,
        ended_at: G,
        ending: G,
    },
    seats: {
        match_id: G,
        seat: G,
        player_id: U,
        ghost_match: G,
        ghost_seat: G,
        result: G,
        rating: G,
        deviation: G,
        rating_after: G,
        deviation_after: G,
        volatility_after: G,
        suspicion: G,
    },
    answers: { match_id: G, seat: G, idx: G, template: G, ms: G, wrong: G, value: G },
    ratings: { player_id: U, mode: G, rating: G, deviation: G, volatility: G, played_at: G },
    puzzles: { day: null, tiles: null, target: null, generator: null },
    plays: { player_id: U, day: G, opened_at: G, closed_at: G, path: G, five: G },
    drills: { id: G, player_id: U, mode: G, template: G, started_at: G, ms: G },
    days: { player_id: U, day: G },
    outages: { starts_at: null, ends_at: null },
    leagues: { id: null, week: null, tier: null, band: null },
    members: { league_id: G, player_id: U, joined_at: G, move: G },
    friends: { a: U, b: U, asker: G, asked_at: G, accepted_at: G },
    blocks: { player_id: U, blocked_id: G, at: G },
    purchases: {
        id: "purchases",
        player_id: U,
        type: "purchases",
        product: "purchases",
        store: "purchases",
        expires_at: "purchases",
        at: "purchases",
    },
    pushes: { player_id: U, category: null, sent_at: null },
    reports: {
        id: null,
        reporter_id: U,
        subject_id: G,
        match_id: G,
        reason: "other-content",
        note: "other-content",
        at: null,
        closed_at: null,
        outcome: null,
        staff: null,
    },
    sanctions: {
        id: null,
        player_id: U,
        type: null,
        starts_at: null,
        ends_at: null,
        reason: null,
        staff: null,
    },
    staff: { email: null, role: null, added_at: null },
    audits: {
        id: null,
        staff: null,
        action: null,
        target: null,
        reason: null,
        data: null,
        at: null,
    },
    events: {
        player_id: U,
        name: "product-interaction",
        props: "product-interaction",
        at: "product-interaction",
    },
};

/** What each analytics event declares. Purchase events are also purchase history. */
const PURCHASE_EVENTS = new Set(["trial_started", "subscribed"]);

/** Every runtime dependency of the app and what it collects, or null for nothing. */
const SDKS: Record<string, Key[]> = {
    "@expo/app-integrity": ["device-id"],
    "@expo/metro-runtime": [],
    "@rally/brand": [],
    "@rally/contract": [],
    "@rally/db": [],
    "@rally/rules": [],
    "@sentry/react-native": ["crash-data", "performance-data"],
    expo: [],
    "expo-application": [],
    "expo-audio": [],
    "expo-blur": [],
    "expo-build-properties": [],
    "expo-camera": [],
    "expo-clipboard": [],
    "expo-constants": [],
    "expo-crypto": [],
    "expo-dev-client": [],
    "expo-font": [],
    "expo-haptics": [],
    "expo-keep-awake": [],
    "expo-linking": [],
    "expo-localization": ["coarse-location"],
    "expo-network": [],
    "expo-notifications": ["device-id"],
    "expo-router": [],
    "expo-secure-store": [],
    "expo-sharing": [],
    "expo-speech": [],
    "expo-splash-screen": [],
    "expo-status-bar": [],
    "expo-store-review": [],
    "expo-system-ui": [],
    "expo-web-browser": [],
    partysocket: [],
    react: [],
    "react-dom": [],
    "react-native": [],
    "react-native-gesture-handler": [],
    "react-native-purchases": ["purchases"],
    "react-native-qrcode-svg": [],
    "react-native-reanimated": [],
    "react-native-safe-area-context": [],
    "react-native-screens": [],
    "react-native-svg": [],
    "react-native-view-shot": [],
    "react-native-web": [],
    "react-native-worklets": [],
    zod: [],
};

/** The schema's columns by table, read from the Drizzle definitions. */
function schemaColumns(): Map<string, string[]> {
    const source = read("packages/db/src/schema.ts");
    const starts = [...source.matchAll(/export const \w+ = pgTable\(\s*"(\w+)"/g)];
    const tables = new Map<string, string[]>();
    starts.forEach((start, i) => {
        const name = start[1] ?? "";
        const body = source.slice(start.index, starts[i + 1]?.index ?? source.length);
        const columns = new Set<string>();
        for (const line of body.split("\n")) {
            const column = /^\s+\w+: \w+\("(\w+)"/.exec(line);
            if (column?.[1]) columns.add(column[1]);
            if (/^\s+\w+: owner\(\)/.test(line)) columns.add("player_id");
        }
        tables.set(name, [...columns]);
    });
    return tables;
}

function eventNames(): string[] {
    const source = read("packages/contract/src/events.ts");
    const list = /export const EVENT_NAMES = \[([\s\S]*?)\] as const/.exec(source)?.[1] ?? "";
    return [...list.matchAll(/"(\w+)"/g)].map((match) => match[1] ?? "");
}

function appDependencies(): string[] {
    const pkg = JSON.parse(read("apps/app/package.json")) as {
        dependencies?: Record<string, string>;
    };
    return Object.keys(pkg.dependencies ?? {});
}

/** Rows of a markdown table whose first cell is a backticked key, as arrays of cells. */
function keyedRows(doc: string, heading: string): string[][] {
    const section = doc.split(`## ${heading}`)[1]?.split(/\n## /)[0] ?? "";
    return section
        .split("\n")
        .filter((line) => /^\| `[\w-]+` \|/.test(line))
        .map((line) =>
            line
                .slice(1, -1)
                .split("|")
                .map((cell) => cell.trim().replace(/^`|`$/g, "")),
        );
}

/** The keys the code collects for: schema columns, Neon Auth's email, events and SDKs. */
function collectedKeys(): Set<Key> {
    const keys = new Set<Key>(["email"]);
    for (const table of Object.values(COLUMNS)) {
        for (const key of Object.values(table)) if (key) keys.add(key);
    }
    for (const name of eventNames()) {
        keys.add(PURCHASE_EVENTS.has(name) ? "purchases" : "product-interaction");
    }
    for (const dependency of appDependencies()) {
        for (const key of SDKS[dependency] ?? []) keys.add(key);
    }
    return keys;
}

function siteUrl(): string {
    const source = read("packages/brand/src/product.ts");
    const url = /siteUrl: "([^"]+)"/.exec(source)?.[1];
    if (!url) throw new Error("No default site address in packages/brand/src/product.ts.");
    return url;
}

/** The paths the site builds a page for, from the .astro files in its pages folder. */
function sitePages(): string[] {
    const dir = join(ROOT, "apps/site/src/pages");
    return readdirSync(dir)
        .filter((file) => file.endsWith(".astro") && file !== "404.astro")
        .map((file) => (file === "index.astro" ? "/" : `/${file.replace(/\.astro$/, "")}`));
}

/** Width and height from a PNG's IHDR chunk. */
function pngSize(path: string): { width: number; height: number } {
    const head = readFileSync(path).subarray(0, 24);
    if (head.toString("latin1", 1, 4) !== "PNG") throw new Error(`${path} isn't a PNG.`);
    return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
}

test.describe("store listings", { tag: "@s6.1" }, () => {
    test("every required field is present and within the store's limit", () => {
        const found = fields();
        expect([...found.keys()].sort()).toEqual(Object.keys(LIMITS).sort());
        for (const [id, limit] of Object.entries(LIMITS)) {
            const text = found.get(id) ?? "";
            expect(text.trim(), `${id} is empty`).not.toBe("");
            expect(text, `${id} has spaces at its ends`).toBe(text.trim());
            if (limit.chars) {
                expect([...text].length, `${id} is too long`).toBeLessThanOrEqual(limit.chars);
            }
            if (limit.bytes) {
                const bytes = Buffer.byteLength(text, "utf8");
                expect(bytes, `${id} is too long`).toBeLessThanOrEqual(limit.bytes);
            }
            if (limit.lines) {
                const lines = text.split("\n");
                expect(lines.length, `${id} has too many lines`).toBeLessThanOrEqual(limit.lines);
                for (const line of lines) {
                    expect([...line].length, `${id}: "${line}"`).toBeLessThanOrEqual(
                        limit.lineChars ?? Infinity,
                    );
                }
            }
        }
    });

    test("the text follows the copy rules and the store rules", () => {
        for (const [id, text] of fields()) {
            expect(text, `${id} has an em dash`).not.toMatch(/—/);
            expect(text, `${id} names another app`).not.toMatch(/matiks/i);
            expect(text, `${id} has a price, which differs by region`).not.toMatch(/[$£€₹]\d/);
            expect(text, `${id} has an emoji`).not.toMatch(/\p{Extended_Pictographic}/u);
        }
        for (const id of ["appstore.keywords.en-US", "appstore.keywords.en-GB"]) {
            const keywords = fields().get(id) ?? "";
            expect(keywords, `${id} has a space after a comma`).not.toMatch(/, /);
            const words = keywords.split(",");
            expect(new Set(words).size, `${id} repeats a keyword`).toBe(words.length);
        }
        const found = fields();
        expect(found.get("appstore.name.en-US")).toMatch(/\bMath\b/);
        expect(found.get("appstore.name.en-GB")).toMatch(/\bMaths\b/);
        expect(found.get("play.title.en-US")).toBe(found.get("appstore.name.en-US"));
        expect(found.get("play.title.en-GB")).toBe(found.get("appstore.name.en-GB"));
    });

    test("descriptions link the terms and privacy policy on the site", () => {
        const site = siteUrl();
        const found = fields();
        for (const id of [
            "appstore.description.en-US",
            "appstore.description.en-GB",
            "play.full.en-US",
            "play.full.en-GB",
        ]) {
            const text = found.get(id) ?? "";
            expect(text, `${id} needs the terms link`).toContain(`${site}/terms`);
            expect(text, `${id} needs the privacy link`).toContain(`${site}/privacy`);
            expect(text, `${id} needs the trial terms`).toMatch(/7-day free trial/);
            expect(text, `${id} needs the age`).toMatch(/aged 13 and over/);
            const urls = [...text.matchAll(/https?:\/\/[^\s)]+/g)].map((match) => match[0]);
            for (const url of urls) expect(url.startsWith(site), url).toBe(true);
        }
        for (const doc of [DOCS.apple, DOCS.play]) {
            expect(doc).toContain(`${site}/privacy`);
        }
    });

    test("every site link in the listings is a page the site builds", () => {
        const site = siteUrl();
        const pages = sitePages();
        for (const doc of Object.values(DOCS)) {
            for (const match of doc.matchAll(/https?:\/\/[^\s)`'"]+/g)) {
                const url = match[0].replace(/[.,;:]+$/, "");
                if (!url.startsWith(site)) continue;
                const path = new URL(url).pathname.replace(/\/$/, "") || "/";
                expect(pages, `${url} has no page in apps/site/src/pages`).toContain(path);
            }
        }
    });

    test("the products and the review account match the code", () => {
        const purchase = read("apps/app/src/purchase.ts");
        const products = [
            ...(/PRODUCTS[^=]*= \{([\s\S]*?)\}/.exec(purchase)?.[1] ?? "").matchAll(/"(\w+)"/g),
        ].map((match) => match[1] ?? "");
        expect(products.length).toBe(2);
        for (const product of products) {
            expect(DOCS.apple, `${product} in app-store.md`).toContain(`\`${product}\``);
            expect(DOCS.play, `${product} in google-play.md`).toContain(`\`${product}\``);
        }
        for (const doc of [DOCS.apple, DOCS.play]) {
            expect(doc).toMatch(/Free trial, 1 week|7-day free trial/);
        }

        const demo = read("packages/db/src/demo.ts");
        const review = /review: \{[\s\S]*?email: "([^"]+)"[\s\S]*?username: "([^"]+)"/.exec(demo);
        const [, email, username] = review ?? [];
        expect(email).toBeTruthy();
        const found = fields();
        expect(found.get("appstore.review-notes")).toContain(email ?? "");
        expect(found.get("appstore.review-notes")).toContain(username ?? "");
        expect(found.get("play.access")).toContain(email ?? "");
    });

    test("the privacy label matches what the code collects", () => {
        const tables = schemaColumns();
        expect([...tables.keys()].sort()).toEqual(Object.keys(COLUMNS).sort());
        for (const [table, columns] of tables) {
            const known = Object.keys(COLUMNS[table] ?? {}).sort();
            expect(columns.sort(), `classify the columns of ${table}`).toEqual(known);
        }

        const events = eventNames();
        expect(events.length).toBeGreaterThan(0);
        for (const name of PURCHASE_EVENTS) expect(events).toContain(name);

        const dependencies = appDependencies().sort();
        expect(dependencies, "classify every app dependency").toEqual(Object.keys(SDKS).sort());

        const rows = keyedRows(DOCS.apple, "App Privacy");
        const declared = new Set(rows.map((row) => row[0]));
        expect([...declared].sort()).toEqual([...collectedKeys()].sort());

        const crash = read("apps/app/src/crash.ts");
        const anonymous = /sendDefaultPii: false/.test(crash) && !/setUser\(/.test(crash);
        const config = read("apps/app/app.config.ts");
        expect(config).toMatch(/NSPrivacyTracking: false/);
        for (const [key, , linked, tracking, purposes] of rows) {
            expect(tracking, `${key} must not be tracking`).toBe("No");
            const diagnostic = key === "crash-data" || key === "performance-data";
            expect(linked, `${key} linked`).toBe(diagnostic && anonymous ? "No" : "Yes");
            if (key === "product-interaction") expect(purposes).toContain("Analytics");
        }
        expect(crash).toMatch(/enableAutoSessionTracking: true/);
        expect(DOCS.apple).toMatch(/never shows the App Tracking Transparency prompt/);
    });

    test("the Play data safety answers pair with the App Store label", () => {
        const apple = new Set(keyedRows(DOCS.apple, "App Privacy").map((row) => row[0]));
        const play = keyedRows(DOCS.play, "Data safety");
        expect(play.length).toBeGreaterThan(0);
        const paired = new Set(play.map((row) => row[2]));
        expect([...paired].sort()).toEqual([...apple].sort());
        for (const [key, , , collected, optional] of play) {
            expect(collected, `${key} collected`).toBe("Yes");
            if (key === "app-interactions") expect(optional).toMatch(/^Yes/);
        }
        expect(DOCS.play).toMatch(/\*\*Shared with third parties:\*\* No\./);
        expect(DOCS.play).toMatch(/\*\*Is all user data encrypted in transit\?\*\* Yes\./);
        const config = read("apps/app/app.config.ts");
        expect(config, "store builds must refuse a plain http API").toMatch(/\^https:/);
        expect(DOCS.play).toMatch(/Delete account/);
        expect(existsSync(join(ROOT, "apps/app/src/delete-account.tsx"))).toBe(true);
    });

    test("the audience is 13 and over and not designed for children", () => {
        expect(DOCS.play).toMatch(/\*\*Target age groups:\*\* 13 to 15, 16 to 17, and 18 and over/);
        expect(DOCS.play).toMatch(/\*\*Designed for children:\*\* No\./);
        expect(DOCS.apple).toMatch(/age rating override to 13\+/);
        expect(DOCS.apple).toMatch(/\| Made for Kids \| No \|/);
    });

    test("the screenshot plan and the video storyboard are complete", () => {
        const plan = keyedShots();
        expect(plan.map((shot) => shot.file)).toEqual([
            "01-duel.png",
            "02-result.png",
            "03-daily.png",
            "04-league.png",
            "05-modes.png",
            "06-profile.png",
        ]);
        for (const shot of plan) {
            expect([...shot.caption].length, shot.caption).toBeLessThanOrEqual(40);
            expect(shot.caption, shot.file).not.toMatch(/—/);
        }
        expect(sizes().map((size) => size.folder)).toEqual(["ios-6.9", "ios-6.5", "android"]);

        const times = [...DOCS.video.matchAll(/^\| (\d):(\d\d) to (\d):(\d\d) \|/gm)].map(
            (match) => Number(match[3]) * 60 + Number(match[4]),
        );
        const length = Math.max(...times);
        expect(length).toBeGreaterThanOrEqual(20);
        expect(length).toBeLessThanOrEqual(30);
        for (const match of DOCS.video.matchAll(/^\|[^|]+\|[^|]+\|[^|]+\| ([^|]*) \|$/gm)) {
            expect([...(match[1] ?? "").trim()].length).toBeLessThanOrEqual(30);
        }
    });

    test("the screenshot set exists once the gallery has run", () => {
        const platforms = ["ios", "android"].filter((platform) =>
            existsSync(join(GALLERY, platform)),
        );
        const framed = existsSync(SHOTS);
        test.skip(
            platforms.length === 0 && !framed,
            "The screen gallery hasn't run, so there are no captures to check.",
        );
        for (const platform of platforms) {
            const files = readdirSync(join(GALLERY, platform)).map((file) =>
                file.replace(/\.png$/, ""),
            );
            for (const shot of keyedShots()) {
                const present = files.some(
                    (file) => file === shot.source || file.endsWith(`-${shot.source}`),
                );
                expect(present, `${platform} capture ${shot.source}`).toBe(true);
            }
        }
        if (!framed) return;
        for (const size of sizes()) {
            for (const shot of keyedShots()) {
                const path = join(SHOTS, size.folder, shot.file);
                expect(existsSync(path), path).toBe(true);
                expect(pngSize(path), path).toEqual({ width: size.width, height: size.height });
            }
        }
        const graphic = join(SHOTS, "android", "feature-graphic.png");
        expect(existsSync(graphic), graphic).toBe(true);
        expect(pngSize(graphic)).toEqual({ width: 1024, height: 500 });
    });
});

type Shot = { file: string; source: string; caption: string };

/** The rows of screenshots.md's table of the six. */
function keyedShots(): Shot[] {
    return [
        ...DOCS.shots.matchAll(/^\| `(\d\d-[\w-]+\.png)` \| `([\w-]+)` \|[^|]+\| ([^|]+) \|/gm),
    ].map((match) => ({
        file: match[1] ?? "",
        source: match[2] ?? "",
        caption: (match[3] ?? "").trim(),
    }));
}

function sizes(): { folder: string; width: number; height: number }[] {
    return [...DOCS.shots.matchAll(/^\| `([\w.-]+)` \| [^|]+ \| (\d+) × (\d+) \|$/gm)].map(
        (match) => ({
            folder: match[1] ?? "",
            width: Number(match[2]),
            height: Number(match[3]),
        }),
    );
}
