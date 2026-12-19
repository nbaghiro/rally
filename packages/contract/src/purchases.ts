import { z } from "zod";

import { IsoTime } from "./protocol.ts";

/** Pro state for the app, and the RevenueCat webhook the Worker receives. */

/** `GET /v1/pro`: computed from the player's latest purchase events. */
export const ProView = z.object({
    pro: z.boolean(),
    status: z.enum(["none", "trial", "active", "cancelled", "grace", "ended"]),
    product: z.string().nullable(),
    expiresAt: IsoTime.nullable(),
    renews: z.boolean(),
    trialAvailable: z.boolean(),
});
export type ProView = z.infer<typeof ProView>;

/**
 * RevenueCat's webhook event types. Types Rally doesn't use (transfers, test events and newer
 * additions) still parse, so the Worker can answer 200 and ignore them instead of making
 * RevenueCat retry.
 */
export const REVENUECAT_TYPES = [
    "INITIAL_PURCHASE",
    "RENEWAL",
    "CANCELLATION",
    "UNCANCELLATION",
    "NON_RENEWING_PURCHASE",
    "SUBSCRIPTION_PAUSED",
    "SUBSCRIPTION_EXTENDED",
    "EXPIRATION",
    "BILLING_ISSUE",
    "PRODUCT_CHANGE",
    "TRANSFER",
    "TEST",
] as const;

export const RevenueCatEvent = z.looseObject({
    id: z.string().min(1).max(128),
    type: z.string().min(1).max(64),
    app_user_id: z.string().min(1),
    original_app_user_id: z.string().optional(),
    product_id: z.string().optional(),
    period_type: z.enum(["TRIAL", "INTRO", "NORMAL", "PROMOTIONAL", "PREPAID"]).optional(),
    store: z.string().optional(),
    environment: z.enum(["SANDBOX", "PRODUCTION"]).optional(),
    event_timestamp_ms: z.number().int(),
    expiration_at_ms: z.number().int().nullable().optional(),
    grace_period_expiration_at_ms: z.number().int().nullable().optional(),
    /** `CUSTOMER_SUPPORT` on a cancellation means the store refunded the purchase. */
    cancel_reason: z.string().nullable().optional(),
});
export type RevenueCatEvent = z.infer<typeof RevenueCatEvent>;

/** `POST /v1/purchases/webhook`, after the Authorization header check. */
export const RevenueCatWebhook = z.looseObject({
    api_version: z.string(),
    event: RevenueCatEvent,
});
export type RevenueCatWebhook = z.infer<typeof RevenueCatWebhook>;
