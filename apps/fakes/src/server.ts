import { serve, type ServerType } from "@hono/node-server";
import { Hono } from "hono";

import { accessFake } from "./access.ts";
import { mailFake } from "./mail.ts";
import { oauthFakes, type Revocation } from "./oauth.ts";
import { pushFake, type PushMessage } from "./push.ts";
import { revenuecatFake, type WebhookEvent } from "./revenuecat.ts";

export const FAKES_PORT = 9509;

export type Fakes = {
    url: string;
    pushes: PushMessage[];
    purchases: WebhookEvent[];
    revocations: Revocation[];
    close: () => Promise<void>;
};

/**
 * Apple and Google sign-in pages, the sign-in codes from Mailpit, the RevenueCat webhook sender,
 * the Expo push sink and the Cloudflare Access issuer for the admin, on one port. Never started
 * in production.
 */
export async function startFakes(options: { port?: number } = {}): Promise<Fakes> {
    if (process.env.NODE_ENV === "production") {
        throw new Error("The fakes never run in production.");
    }
    // Hono builds its matcher on the first request and refuses routes after that, so requests
    // that arrive while the routes are still being added get a 503 instead of the router.
    let root: Hono | null = null;
    const server = await new Promise<ServerType>((resolve, reject) => {
        const started = serve(
            {
                fetch: (request) =>
                    root ? root.fetch(request) : new Response("Starting", { status: 503 }),
                port: options.port ?? 0,
                hostname: "127.0.0.1",
            },
            () => resolve(started),
        );
        started.once("error", reject);
    });
    // Node closes an idle connection after 5 seconds; workerd can reuse one at that moment and
    // fail with "Network connection lost", so hold idle connections longer than clients do.
    if ("keepAliveTimeout" in server) {
        server.keepAliveTimeout = 65_000;
        server.headersTimeout = 66_000;
    }
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : options.port;
    const url = `http://localhost:${port}`;
    const push = pushFake();
    const revenuecat = revenuecatFake({
        workerUrl: process.env.WORKER_URL ?? "http://localhost:9501",
        auth: process.env.REVENUECAT_WEBHOOK_AUTH ?? "rally-local-revenuecat",
    });
    const app = new Hono();
    app.get("/health", (c) => c.json({ ok: true }));
    const revocations: Revocation[] = [];
    app.route("/", await oauthFakes(url, revocations));
    app.route("/", push.app);
    app.route("/", mailFake(process.env.MAILPIT_URL ?? "http://localhost:9506"));
    app.route("/", revenuecat.app);
    app.route("/", await accessFake(url));
    root = app;
    return {
        url,
        pushes: push.sent,
        purchases: revenuecat.sent,
        revocations,
        close: () =>
            new Promise<void>((resolve, reject) =>
                server.close((error) => (error ? reject(error) : resolve())),
            ),
    };
}

if (import.meta.main) {
    const fakes = await startFakes({ port: Number(process.env.FAKES_PORT ?? FAKES_PORT) });
    process.stdout.write(`${JSON.stringify({ level: "info", msg: "fakes", url: fakes.url })}\n`);
}
