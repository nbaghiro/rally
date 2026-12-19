import { describe, expect, it } from "vitest";

import { GRACE_DAYS, TRIAL_DAYS, webhookEvent } from "./revenuecat.ts";

const DAY = 86_400_000;
const at = Date.parse("2026-12-19T12:00:00Z");

describe("RevenueCat events", () => {
    it("starts a trial as an initial purchase in the trial period", () => {
        const event = webhookEvent({ type: "TRIAL", app_user_id: "p1" }, at);
        expect(event).toMatchObject({
            type: "INITIAL_PURCHASE",
            period_type: "TRIAL",
            expiration_at_ms: at + TRIAL_DAYS * DAY,
        });
    });

    it("renews a monthly plan for a month and a yearly plan for a year", () => {
        const monthly = webhookEvent(
            { type: "RENEWAL", app_user_id: "p1", product_id: "rally_pro_monthly" },
            at,
        );
        expect(monthly?.expiration_at_ms).toBe(at + 30 * DAY);
        const yearly = webhookEvent({ type: "RENEWAL", app_user_id: "p1" }, at);
        expect(yearly?.expiration_at_ms).toBe(at + 365 * DAY);
    });

    it("sends cancellations, refunds and billing issues as RevenueCat does", () => {
        expect(webhookEvent({ type: "CANCELLATION", app_user_id: "p1" }, at)).toMatchObject({
            type: "CANCELLATION",
            cancel_reason: "UNSUBSCRIBE",
        });
        expect(webhookEvent({ type: "refund", app_user_id: "p1" }, at)).toMatchObject({
            type: "CANCELLATION",
            cancel_reason: "CUSTOMER_SUPPORT",
            expiration_at_ms: at,
        });
        expect(webhookEvent({ type: "BILLING_ISSUE", app_user_id: "p1" }, at)).toMatchObject({
            type: "BILLING_ISSUE",
            grace_period_expiration_at_ms: at + GRACE_DAYS * DAY,
        });
    });

    it("keeps a given id so a delivery can be repeated, and refuses unknown types", () => {
        expect(webhookEvent({ type: "RENEWAL", app_user_id: "p1", id: "evt_1" }, at)?.id).toBe(
            "evt_1",
        );
        expect(webhookEvent({ type: "GIFT", app_user_id: "p1" }, at)).toBeNull();
        expect(webhookEvent({ type: "RENEWAL" }, at)).toBeNull();
    });
});
