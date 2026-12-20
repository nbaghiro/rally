import { Hono, type Context } from "hono";
import type { z } from "zod";

import type { GuestSession, GuestStart } from "@rally/contract/auth";
import type { ServerConfig } from "@rally/contract/config";
import type { Health } from "@rally/contract/health";
import { ROOM_ALPHABET, RoomCode } from "@rally/contract/primitives";
import { PROTOCOL, PROTOCOL_VERSION } from "@rally/contract/protocol";
import type { ProView } from "@rally/contract/purchases";
import type { RouteKey } from "@rally/contract/routes";
import { ROOM_SIZE_FREE, ROOM_SIZE_PRO, type RoomCreate } from "@rally/contract/room";
import { proFor } from "@rally/db/money";
import { firstDay } from "@rally/db/daily";
import { createGuest, isGuest, playerById } from "@rally/db/players";
import { liveConfig } from "@rally/db/safety";
import { utcDate } from "@rally/rules/calendar";

import { ApiError, INTERNAL, errorResponse, identify, parsed, type App } from "./api.ts";
import { signGuest, tokenFrom, verifyToken } from "./auth.ts";
import { iso, now } from "./clock.ts";
import { readConfig } from "./config.ts";
import { database } from "./database.ts";
import { account } from "./account.ts";
import { admin } from "./admin.ts";
import { boards } from "./boards.ts";
import { jobHooks } from "./cron.ts";
import { daily } from "./daily.ts";
import { drills } from "./drills.ts";
import { friends } from "./friends.ts";
import { leagues } from "./league.ts";
import { dev } from "./dev.ts";
import { devices } from "./devices.ts";
import { events } from "./events.ts";
import { matches } from "./history.ts";
import { profile } from "./profile.ts";
import { purchases } from "./purchases.ts";
import { expectSocial, safety } from "./safety.ts";
import { reportError } from "./sentry.ts";
import type { Env } from "./env.ts";
import { STAND_IN_PATH, standInNeon } from "./fakes.ts";
import { jobFor, runJob } from "./jobs.ts";
import { linkText, type LinkText } from "./links.ts";
import { signin } from "./signin.ts";

export { Duel } from "./duel.ts";
export { Player } from "./player.ts";
export { Queue } from "./queue.ts";
export { Room } from "./room.ts";

const app = new Hono<App>();

app.onError((error, c) => {
    if (error instanceof ApiError) return errorResponse(error.code, error.message, error.extra);
    c.executionCtx.waitUntil(
        reportError(c.env, { error, where: `${c.req.method} ${c.req.routePath}`, url: c.req.url }),
    );
    const message = c.env.RALLY_ENV === "production" ? "Something went wrong." : error.message;
    return errorResponse("server_error", message);
});

// The web player's dev server (Expo on 9504) is another origin than the Worker. With the
// stand-ins on, and only then, the Worker answers it as it would its own /play pages.
const DEV_WEB_ORIGINS = new Set(["http://localhost:9504", "http://127.0.0.1:9504"]);

app.use("/v1/*", async (c, next) => {
    const origin = c.req.header("origin");
    if (!origin || !DEV_WEB_ORIGINS.has(origin) || !readConfig(c.env).standIns) return next();
    const headers = {
        "access-control-allow-origin": origin,
        "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
        "access-control-allow-headers": "authorization, content-type, accept",
        "access-control-max-age": "600",
        vary: "origin",
    };
    if (c.req.method === "OPTIONS") return new Response(null, { status: 204, headers });
    await next();
    for (const [name, value] of Object.entries(headers)) c.res.headers.set(name, value);
});

app.get("/v1/health", (c) => {
    const { standIns } = readConfig(c.env);
    return c.json<Health>({ ok: true, service: "rally", protocol: PROTOCOL, standIns });
});

// Cached for a minute, so maintenance set in the admin reaches every client within that time.
app.get("/v1/config", async (c) => {
    const db = database(c.env);
    const [live, launch] = await Promise.all([liveConfig(db), firstDay(db)]);
    const at = now();
    c.header("cache-control", "public, max-age=60");
    return c.json<ServerConfig>({
        minProtocol: Math.max(1, live.minProtocol ?? PROTOCOL_VERSION),
        maintenance: live.maintenance,
        flags: Object.fromEntries(live.flags.map((flag) => [flag.name, flag.on])),
        launchDay: launch ?? utcDate(at),
        now: iso(at),
    });
});

app.get("/v1/pro", async (c) => {
    const me = await identify(c, "GET /v1/pro");
    const pro = await proFor(database(c.env), me.playerId);
    return c.json<ProView>({
        pro: pro.pro,
        status: pro.status,
        product: pro.product,
        expiresAt: pro.expiresAt,
        renews: pro.pro && (pro.status === "active" || pro.status === "trial"),
        trialAvailable: pro.trialAvailable,
    });
});

app.post("/v1/auth/guest", async (c) => {
    const input = await parsed<GuestStart>(c, "POST /v1/auth/guest");
    const db = database(c.env);
    let playerId: string | null = null;
    if (input.jwt) {
        const known = await verifyToken(c.env, input.jwt);
        const player = known?.guest ? await playerById(db, known.playerId) : null;
        if (player && isGuest(player) && !player.deletedAt) playerId = player.id;
    }
    if (!playerId) {
        playerId = crypto.randomUUID();
        const cf = c.req.raw.cf as { timezone?: string } | undefined;
        await db.query(createGuest({ id: playerId, timezone: cf?.timezone ?? "UTC" }));
    }
    const { jwt, exp } = await signGuest(c.env, playerId);
    return c.json<GuestSession>({ jwt, expiresAt: new Date(exp * 1000).toISOString(), playerId });
});

app.post("/v1/rooms", async (c) => {
    const me = await identify(c, "POST /v1/rooms");
    const { settings } = await parsed<z.infer<typeof RoomCreate>>(c, "POST /v1/rooms");
    const db = database(c.env);
    const [player, pro] = await Promise.all([playerById(db, me.playerId), proFor(db, me.playerId)]);
    if (!player) throw new ApiError("unauthorized");
    await expectSocial(db, me.playerId);
    if (settings.mode === "sprint" && settings.templates && !pro.pro) {
        throw new ApiError("pro_required", "Custom question types are a Pro setting.");
    }
    for (let tries = 0; tries < 12; tries++) {
        const letters = crypto.getRandomValues(new Uint8Array(6));
        const code = [...letters].map((b) => ROOM_ALPHABET[b % ROOM_ALPHABET.length]).join("");
        const opened = await c.env.ROOM.getByName(code).open({
            code,
            host: me.playerId,
            hostUsername: player.username,
            settings,
            capacity: pro.pro ? ROOM_SIZE_PRO : ROOM_SIZE_FREE,
        });
        if (opened) return c.json({ code });
    }
    throw new ApiError("server_error", "No free room code.");
});

/** Socket upgrades: verify the token, then hand the upgrade to the object with the player id. */
async function upgrade(
    c: Context<App>,
    key: RouteKey,
    stub: { fetch(request: Request): Promise<Response> },
): Promise<Response> {
    if (c.req.header("upgrade")?.toLowerCase() !== "websocket") {
        throw new ApiError("bad_request", "Expected a WebSocket upgrade.");
    }
    const me = await identify(c, key);
    const cf = c.req.raw.cf as { colo?: string; continent?: string } | undefined;
    const headers = new Headers({ upgrade: "websocket" });
    headers.set(INTERNAL.player, me.playerId);
    headers.set(INTERNAL.guest, me.guest ? "1" : "0");
    headers.set(INTERNAL.region, cf?.continent ?? "XX");
    headers.set(INTERNAL.colo, cf?.colo ?? "local");
    return stub.fetch(new Request(c.req.url, { headers }));
}

app.get("/v1/live", async (c) => {
    const token = tokenFrom(c.req.raw);
    const me = token ? await verifyToken(c.env, token) : null;
    if (!me) throw new ApiError("unauthorized");
    return upgrade(c, "GET /v1/live", c.env.PLAYER.getByName(me.playerId));
});

app.get("/v1/duels/:id", (c) =>
    upgrade(c, "GET /v1/duels/:id", c.env.DUEL.getByName(c.req.param("id").toLowerCase())),
);

app.get("/v1/rooms/:code", (c) => {
    const code = RoomCode.safeParse(c.req.param("code").toUpperCase());
    if (!code.success) throw new ApiError("room_not_found");
    return upgrade(c, "GET /v1/rooms/:code", c.env.ROOM.getByName(code.data));
});

app.route("/", signin);
app.route("/", account);
app.route("/", devices);
app.route("/", profile);
app.route("/", matches);
app.route("/", events);
app.route("/", daily);
app.route("/", drills);
app.route("/", leagues);
app.route("/", boards);
app.route("/", friends);
app.route("/", safety);
app.route("/", purchases);
app.route("/", admin);
app.route("/v1/dev", dev);

app.all("/v1/*", () => errorResponse("not_found", "No such route."));

app.all(`${STAND_IN_PATH}/*`, (c) => standInNeon(c.env, c.req.raw));

/**
 * The static builds. The admin console lives on the admin host only, under /admin in the assets;
 * the web player is a single-page app under /play; everything else is the site.
 */
app.all("*", async (c) => {
    readConfig(c.env);
    const url = new URL(c.req.url);
    const admin = url.hostname.startsWith("admin.");
    if (!admin && (url.pathname === "/admin" || url.pathname.startsWith("/admin/"))) {
        return c.notFound();
    }
    if (admin) url.pathname = `/admin${url.pathname}`;
    const response = await c.env.ASSETS.fetch(new Request(url, c.req.raw));
    if (response.status !== 404 || c.req.method !== "GET") return response;
    const app = admin ? "/admin/" : url.pathname.startsWith("/play") ? "/play/" : null;
    if (app) return c.env.ASSETS.fetch(new Request(new URL(app, url), c.req.raw));
    const link = /^\/([rud])\/([^/]+)\/?$/.exec(url.pathname);
    const text = link ? linkText(link[1] ?? "", link[2] ?? "") : null;
    // Both pages are rewritten from another file, so the browser's validators for this address
    // mustn't reach the assets, which would answer 304 for the file and leave nothing to send.
    if (text) {
        const page = await c.env.ASSETS.fetch(new URL("/link/", url));
        if (page.ok) return linkPage(page, text);
    }
    return c.env.ASSETS.fetch(new URL("/404", url)).then((page) => withoutEtag(page, 404));
});

function withoutEtag(page: Response, status = page.status): Response {
    const headers = new Headers(page.headers);
    headers.delete("etag");
    return new Response(page.body, { status, headers });
}

/** The site's link page with the text for this link written into its marked elements. */
function linkPage(page: Response, text: LinkText): Response {
    const fill = (value: string) => ({
        element(element: Element) {
            element.setInnerContent(value);
        },
    });
    return new HTMLRewriter()
        .on('[data-link="kind"]', fill(text.kind))
        .on('[data-link="name"]', fill(text.name))
        .on('[data-link="help"]', fill(text.help))
        .on("title", fill(`${text.name} · Rally`))
        .transform(withoutEtag(page));
}

export default {
    fetch: app.fetch,
    async scheduled(controller, env, ctx) {
        readConfig(env);
        const job = jobFor(controller.cron);
        const db = database(env);
        ctx.waitUntil(
            runJob(job, db, now(), jobHooks(env, db)).catch((error: unknown) =>
                reportError(env, { error, where: `job ${job}` }).then(() => {
                    throw error;
                }),
            ),
        );
    },
} satisfies ExportedHandler<Env>;
