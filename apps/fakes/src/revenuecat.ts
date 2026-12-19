import { randomUUID } from "node:crypto";

import { Hono } from "hono";

/**
 * Sends RevenueCat webhook events to the Worker the way RevenueCat does: a JSON body with
 * `api_version` and `event`, and the configured value in the Authorization header. Tests and
 * the bots post `{ type, app_user_id, product_id }` to `/revenuecat/send`. RevenueCat has no
 * refund event: a refund arrives as a cancellation with `cancel_reason: "CUSTOMER_SUPPORT"`, so
 * `type: "REFUND"` here sends exactly that.
 */

export const EVENT_TYPES = [
    "INITIAL_PURCHASE",
    "RENEWAL",
    "CANCELLATION",
    "UNCANCELLATION",
    "EXPIRATION",
    "BILLING_ISSUE",
    "PRODUCT_CHANGE",
] as const;

export type EventType = (typeof EVENT_TYPES)[number];

export type WebhookEvent = {
    id: string;
    type: EventType;
    app_user_id: string;
    product_id: string;
    store: "APP_STORE" | "PLAY_STORE";
    environment: "SANDBOX";
    event_timestamp_ms: number;
    expiration_at_ms: number | null;
    period_type: "TRIAL" | "NORMAL";
    cancel_reason: "CUSTOMER_SUPPORT" | "UNSUBSCRIBE" | null;
};

export function revenuecatFake(options: { workerUrl: string; auth: string }): {
    app: Hono;
    sent: WebhookEvent[];
} {
    const app = new Hono();
    const sent: WebhookEvent[] = [];

    app.post("/revenuecat/send", async (c) => {
        const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
        const refund = body.type === "REFUND";
        const type = refund ? "CANCELLATION" : EVENT_TYPES.find((name) => name === body.type);
        if (!type || typeof body.app_user_id !== "string") {
            return c.json({ error: "type and app_user_id are required" }, 400);
        }
        const now = Date.now();
        const event: WebhookEvent = {
            id: typeof body.id === "string" ? body.id : randomUUID(),
            type,
            app_user_id: body.app_user_id,
            product_id: typeof body.product_id === "string" ? body.product_id : "rally_pro_yearly",
            store: body.store === "PLAY_STORE" ? "PLAY_STORE" : "APP_STORE",
            environment: "SANDBOX",
            event_timestamp_ms: now,
            expiration_at_ms: type === "EXPIRATION" || refund ? now : now + 365 * 86_400_000,
            period_type: body.trial === true ? "TRIAL" : "NORMAL",
            cancel_reason: refund
                ? "CUSTOMER_SUPPORT"
                : type === "CANCELLATION"
                  ? "UNSUBSCRIBE"
                  : null,
        };
        sent.push(event);
        const reply = await fetch(`${options.workerUrl}/v1/purchases/webhook`, {
            method: "POST",
            headers: { "content-type": "application/json", authorization: options.auth },
            body: JSON.stringify({ api_version: "1.0", event }),
        }).catch((error: unknown) => error);
        if (reply instanceof Response) {
            return c.json({ event, worker: { status: reply.status } });
        }
        return c.json({ event, worker: { error: String(reply) } }, 502);
    });

    app.get("/revenuecat/test/sent", (c) => c.json({ sent }));

    return { app, sent };
}
