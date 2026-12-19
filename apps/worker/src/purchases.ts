// RevenueCat's webhook (`POST /v1/purchases/webhook`). The Authorization header must match the
// value set in RevenueCat; each event is stored once under RevenueCat's event id, so a repeated
// delivery changes nothing. Pro and the trial are computed from these events by the `pro` view.
// Renewals, cancellations and refunds also go into `events` unless the player turned analytics
// off.
import { Hono } from "hono";

import type { StoreEventName } from "@rally/contract/events";
import { PlayerId } from "@rally/contract/primitives";
import { RevenueCatWebhook, type RevenueCatEvent } from "@rally/contract/purchases";
import { saveStoreEvent } from "@rally/db/events";
import { savePurchase } from "@rally/db/money";
import { playerById } from "@rally/db/players";
import type { PurchaseType } from "@rally/rules/pro";

import { ApiError, type App } from "./api.ts";
import { readConfig } from "./config.ts";
import { database } from "./database.ts";
import type { Env } from "./env.ts";
import { analyticsOn } from "./events.ts";

/** The Authorization value the fakes send while the stand-ins are on. */
export const STAND_IN_WEBHOOK_AUTH = "rally-local-revenuecat";

function expectedAuth(env: Env): string | null {
    const set = env.REVENUECAT_WEBHOOK_AUTH?.trim();
    if (set) return set;
    return readConfig(env).standIns ? STAND_IN_WEBHOOK_AUTH : null;
}

/** Compares in time that doesn't depend on where the strings differ. */
function sameText(a: string, b: string): boolean {
    const x = new TextEncoder().encode(a);
    const y = new TextEncoder().encode(b);
    let diff = x.length ^ y.length;
    for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
    return diff === 0;
}

export type Stored = { type: PurchaseType; expiresAt: number | null };

/**
 * How Rally stores a RevenueCat event, or null for one it doesn't use. A refund arrives as a
 * cancellation by customer support; a billing issue keeps Pro until the grace period ends.
 */
export function storedAs(event: RevenueCatEvent): Stored | null {
    const expires = event.expiration_at_ms ?? null;
    switch (event.type) {
        case "INITIAL_PURCHASE":
            return {
                type: event.period_type === "TRIAL" ? "trial" : "initial_purchase",
                expiresAt: expires,
            };
        case "RENEWAL":
        case "SUBSCRIPTION_EXTENDED":
            return { type: "renewal", expiresAt: expires };
        case "PRODUCT_CHANGE":
            return { type: "product_change", expiresAt: expires };
        case "UNCANCELLATION":
            return { type: "uncancellation", expiresAt: expires };
        case "CANCELLATION":
            return event.cancel_reason === "CUSTOMER_SUPPORT"
                ? { type: "refund", expiresAt: event.event_timestamp_ms }
                : { type: "cancellation", expiresAt: expires };
        case "BILLING_ISSUE":
            return {
                type: "billing_issue",
                expiresAt: event.grace_period_expiration_at_ms ?? expires,
            };
        case "EXPIRATION":
            return { type: "expiration", expiresAt: expires };
        default:
            return null;
    }
}

const STORE_EVENTS: Partial<Record<PurchaseType, StoreEventName>> = {
    renewal: "renewal",
    cancellation: "cancellation",
    refund: "refund",
};

export const purchases = new Hono<App>();

purchases.post("/v1/purchases/webhook", async (c) => {
    const expected = expectedAuth(c.env);
    const given = c.req.header("authorization") ?? "";
    if (!expected || !sameText(given, expected)) throw new ApiError("unauthorized");
    const parsed = RevenueCatWebhook.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw new ApiError("bad_request", parsed.error.message);
    const event = parsed.data.event;
    const ignore = () => c.json({ stored: false });
    const stored = storedAs(event);
    if (!stored) return ignore();
    if (event.environment === "SANDBOX" && readConfig(c.env).environment === "production") {
        return ignore();
    }
    // Anonymous RevenueCat ids and players who have gone are acknowledged, so RevenueCat stops
    // retrying, and nothing is stored.
    const id = PlayerId.safeParse(event.app_user_id);
    if (!id.success) return ignore();
    const db = database(c.env);
    const player = await playerById(db, id.data);
    if (!player || player.deletedAt) return ignore();
    const at = new Date(event.event_timestamp_ms).toISOString();
    const name = STORE_EVENTS[stored.type];
    await db.transaction([
        ...(name && analyticsOn(player)
            ? [
                  saveStoreEvent(event.id, {
                      playerId: player.id,
                      name,
                      props: { product: event.product_id ?? null, store: event.store ?? null },
                      at,
                  }),
              ]
            : []),
        savePurchase({
            id: event.id,
            playerId: player.id,
            type: stored.type,
            product: event.product_id ?? "unknown",
            store: event.store ?? "unknown",
            expiresAt: stored.expiresAt === null ? null : new Date(stored.expiresAt).toISOString(),
            at,
        }),
    ]);
    return c.json({ stored: true });
});
