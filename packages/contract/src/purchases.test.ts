import { describe, expect, it } from "vitest";

import { RevenueCatWebhook } from "./purchases.ts";

describe("RevenueCat webhook", () => {
    const event = {
        id: "evt_1",
        type: "CANCELLATION",
        app_user_id: "0193e1a0-0000-7000-8000-000000000001",
        product_id: "rally_pro_yearly",
        store: "APP_STORE",
        environment: "SANDBOX",
        event_timestamp_ms: 1_766_000_000_000,
        expiration_at_ms: 1_766_000_000_000,
        period_type: "NORMAL",
        cancel_reason: "CUSTOMER_SUPPORT",
    };

    it("parses an event and keeps fields Rally doesn't read", () => {
        const body = { api_version: "1.0", event: { ...event, aliases: ["a"] } };
        expect(RevenueCatWebhook.parse(body)).toEqual(body);
    });

    it("still parses event types Rally doesn't use, so the Worker can acknowledge them", () => {
        const body = { api_version: "1.0", event: { ...event, type: "TRANSFER" } };
        expect(RevenueCatWebhook.safeParse(body).success).toBe(true);
    });

    it("refuses an event without an id or a player", () => {
        const noId = { ...event, id: undefined };
        expect(RevenueCatWebhook.safeParse({ api_version: "1.0", event: noId }).success).toBe(
            false,
        );
        const noPlayer = { ...event, app_user_id: "" };
        expect(RevenueCatWebhook.safeParse({ api_version: "1.0", event: noPlayer }).success).toBe(
            false,
        );
    });
});
