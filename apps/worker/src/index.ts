import { Hono } from "hono";

import type { Health } from "@rally/contract/health";
import { PROTOCOL } from "@rally/contract/protocol";

import { readConfig } from "./config.ts";
import type { Env } from "./env.ts";
import { jobFor } from "./jobs.ts";

export { Duel } from "./duel.ts";
export { Player } from "./player.ts";
export { Queue } from "./queue.ts";
export { Room } from "./room.ts";

const app = new Hono<{ Bindings: Env }>();

app.onError((error, c) => {
    const message = c.env.RALLY_ENV === "production" ? "Something went wrong." : error.message;
    return c.json({ code: "internal", message }, 500);
});

app.get("/v1/health", (c) => {
    const { standIns } = readConfig(c.env);
    return c.json<Health>({ ok: true, service: "rally", protocol: PROTOCOL, standIns });
});

app.all("/v1/*", (c) => c.json({ code: "not_found", message: "No such route." }, 404));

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
    return c.env.ASSETS.fetch(new Request(new URL("/404.html", url), c.req.raw)).then(
        (page) => new Response(page.body, { status: 404, headers: page.headers }),
    );
});

export default {
    fetch: app.fetch,
    async scheduled(controller, env) {
        readConfig(env);
        jobFor(controller.cron);
    },
} satisfies ExportedHandler<Env>;
