import { randomUUID } from "node:crypto";

import { Hono } from "hono";

/**
 * Sends RevenueCat webhook events to the Worker the way RevenueCat does: a JSON body with
 * `api_version` and `event`, and the configured value in the Authorization header. The app's
 * development stub, the tests and the bots post `{ type, app_user_id, product_id }` to
 * `/revenuecat/send`, where `type` is one of RevenueCat's event types or one of these shortcuts:
 *
 * - `TRIAL`: an initial purchase in the 7-day trial period.
 * - `REFUND`: RevenueCat has no refund event, so this sends a cancellation with
 *   `cancel_reason: "CUSTOMER_SUPPORT"`, which is how a store refund arrives.
 *
 * Expiry follows the product: a month for a product id with `monthly` in it, a year otherwise,
 * 7 days in a trial, and a 16-day grace period after a billing issue. `at_ms` sets the event's
 * time, for runs that move the Worker's dev clock. `id` repeats a delivery.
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

export const SHORTCUTS = ["TRIAL", "REFUND"] as const;

const DAY = 86_400_000;
export const TRIAL_DAYS = 7;
export const GRACE_DAYS = 16;

export type WebhookEvent = {
    id: string;
    type: EventType;
    app_user_id: string;
    original_app_user_id: string;
    product_id: string;
    store: "APP_STORE" | "PLAY_STORE";
    environment: "SANDBOX";
    event_timestamp_ms: number;
    purchased_at_ms: number;
    expiration_at_ms: number | null;
    grace_period_expiration_at_ms: number | null;
    period_type: "TRIAL" | "NORMAL";
    cancel_reason: "CUSTOMER_SUPPORT" | "UNSUBSCRIBE" | "BILLING_ERROR" | null;
};

function periodMs(product: string, trial: boolean): number {
    if (trial) return TRIAL_DAYS * DAY;
    return product.includes("monthly") ? 30 * DAY : 365 * DAY;
}

/** The event RevenueCat would send for a shortcut or a type, at `at`. */
export function webhookEvent(body: Record<string, unknown>, at: number): WebhookEvent | null {
    const name = typeof body.type === "string" ? body.type.toUpperCase() : "";
    const refund = name === "REFUND";
    const trialShortcut = name === "TRIAL";
    const type: EventType | undefined = refund
        ? "CANCELLATION"
        : trialShortcut
          ? "INITIAL_PURCHASE"
          : EVENT_TYPES.find((t) => t === name);
    if (!type || typeof body.app_user_id !== "string" || body.app_user_id === "") return null;
    const product = typeof body.product_id === "string" ? body.product_id : "rally_pro_yearly";
    const trial = trialShortcut || (body.trial === true && type === "INITIAL_PURCHASE");
    const ends = at + periodMs(product, trial);
    const grace = type === "BILLING_ISSUE" ? at + GRACE_DAYS * DAY : null;
    return {
        id: typeof body.id === "string" ? body.id : randomUUID(),
        type,
        app_user_id: body.app_user_id,
        original_app_user_id: body.app_user_id,
        product_id: product,
        store: body.store === "PLAY_STORE" ? "PLAY_STORE" : "APP_STORE",
        environment: "SANDBOX",
        event_timestamp_ms: at,
        purchased_at_ms: at,
        expiration_at_ms:
            type === "EXPIRATION" || refund ? at : type === "BILLING_ISSUE" ? at : ends,
        grace_period_expiration_at_ms: grace,
        period_type: trial ? "TRIAL" : "NORMAL",
        cancel_reason: refund
            ? "CUSTOMER_SUPPORT"
            : type === "CANCELLATION"
              ? "UNSUBSCRIBE"
              : type === "BILLING_ISSUE"
                ? "BILLING_ERROR"
                : null,
    };
}

export function revenuecatFake(options: { workerUrl: string; auth: string }): {
    app: Hono;
    sent: WebhookEvent[];
} {
    const app = new Hono();
    const sent: WebhookEvent[] = [];

    app.post("/revenuecat/send", async (c) => {
        const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
        const at = typeof body.at_ms === "number" ? body.at_ms : Date.now();
        const event = webhookEvent(body, at);
        if (!event) {
            return c.json(
                {
                    error: `type (one of ${[...EVENT_TYPES, ...SHORTCUTS].join(", ")}) and app_user_id are required`,
                },
                400,
            );
        }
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
