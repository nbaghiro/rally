import { randomBytes } from "node:crypto";

import { Hono } from "hono";

/**
 * A stand-in for Expo's push service (`POST /--/api/v2/push/send`) that records each message so
 * tests can read what would have reached a phone. The Worker sends to `<fakes>/push` while the
 * stand-ins are on.
 */

export type PushMessage = { to: string; title?: string; body?: string; data?: unknown };

export function pushFake(): { app: Hono; sent: PushMessage[] } {
    const app = new Hono();
    const sent: PushMessage[] = [];

    app.post("/push/--/api/v2/push/send", async (c) => {
        const body: unknown = await c.req.json().catch(() => null);
        const messages = Array.isArray(body) ? body : [body];
        const valid = messages.filter(
            (item): item is PushMessage =>
                typeof item === "object" && item !== null && typeof item.to === "string",
        );
        if (valid.length !== messages.length) {
            return c.json(
                { errors: [{ code: "VALIDATION_ERROR", message: '"to" is required.' }] },
                400,
            );
        }
        sent.push(...valid);
        return c.json({
            data: valid.map(() => ({ status: "ok", id: randomBytes(8).toString("hex") })),
        });
    });

    app.get("/push/test/sent", (c) => c.json({ sent }));
    app.delete("/push/test/sent", (c) => {
        sent.length = 0;
        return c.json({ sent });
    });

    return { app, sent };
}
