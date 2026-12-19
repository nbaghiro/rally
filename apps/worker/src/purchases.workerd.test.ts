import { afterEach, describe, expect, it } from "vitest";

import { ProView } from "@rally/contract/purchases";

import { call, env, makePlayer, resetClock, type TestPlayer } from "./client.workerd.ts";
import { database } from "./database.ts";

afterEach(resetClock);

const AUTH = "rally-local-revenuecat";
const DAY = 86_400_000;

type Event = Record<string, unknown>;

function event(player: TestPlayer, type: string, extra: Event = {}): Event {
    const at = Date.now();
    return {
        id: crypto.randomUUID(),
        type,
        app_user_id: player.playerId,
        product_id: "rally_pro_yearly",
        store: "APP_STORE",
        environment: "SANDBOX",
        period_type: "NORMAL",
        event_timestamp_ms: at,
        expiration_at_ms: at + 365 * DAY,
        ...extra,
    };
}

function deliver(body: Event, auth = AUTH): Promise<Response> {
    return call("POST", "/v1/purchases/webhook", {
        body: { api_version: "1.0", event: body },
        headers: { authorization: auth },
    });
}

async function pro(player: TestPlayer) {
    return ProView.parse(await (await call("GET", "/v1/pro", { jwt: player.jwt })).json());
}

async function eventNames(player: TestPlayer): Promise<string[]> {
    const { rows } = await database(env).query({
        text: "select name from events where player_id = $1 order by at, name",
        values: [player.playerId],
    });
    return rows.map((row) => String(row.name));
}

describe("the RevenueCat webhook", () => {
    it("refuses a wrong Authorization header", async () => {
        const player = await makePlayer();
        expect((await deliver(event(player, "INITIAL_PURCHASE"), "Bearer wrong")).status).toBe(401);
        expect((await pro(player)).pro).toBe(false);
    });

    it("starts a trial, converts, and keeps a repeated delivery once", async () => {
        const player = await makePlayer();
        expect((await pro(player)).trialAvailable).toBe(true);
        const trial = event(player, "INITIAL_PURCHASE", {
            period_type: "TRIAL",
            expiration_at_ms: Date.now() + 7 * DAY,
        });
        expect((await deliver(trial)).status).toBe(200);
        expect(await pro(player)).toMatchObject({
            pro: true,
            status: "trial",
            trialAvailable: false,
        });
        const renewal = event(player, "RENEWAL", { event_timestamp_ms: Date.now() + 1 });
        await deliver(renewal);
        await deliver(renewal);
        expect(await pro(player)).toMatchObject({ pro: true, status: "active", renews: true });
        const { rows } = await database(env).query({
            text: "select count(*)::integer as n from purchases where player_id = $1",
            values: [player.playerId],
        });
        expect(rows[0]?.n).toBe(2);
        expect(await eventNames(player)).toEqual(["renewal"]);
    });

    it("keeps Pro through a billing issue's grace period with the grace status", async () => {
        const player = await makePlayer();
        await deliver(event(player, "INITIAL_PURCHASE"));
        await deliver(
            event(player, "BILLING_ISSUE", {
                event_timestamp_ms: Date.now() + 1,
                expiration_at_ms: Date.now(),
                grace_period_expiration_at_ms: Date.now() + 16 * DAY,
            }),
        );
        const state = await pro(player);
        expect(state).toMatchObject({ pro: true, status: "grace", renews: false });
        expect(Date.parse(state.expiresAt ?? "")).toBeGreaterThan(Date.now() + 15 * DAY);
    });

    it("ends Pro at once on a refund and records it", async () => {
        const player = await makePlayer();
        await deliver(event(player, "INITIAL_PURCHASE"));
        await deliver(
            event(player, "CANCELLATION", {
                cancel_reason: "CUSTOMER_SUPPORT",
                event_timestamp_ms: Date.now() + 1,
            }),
        );
        expect(await pro(player)).toMatchObject({ pro: false, status: "ended" });
        expect(await eventNames(player)).toEqual(["refund"]);
    });

    it("keeps a cancelled plan until it expires and stores no events when analytics are off", async () => {
        const player = await makePlayer();
        const off = await call("PATCH", "/v1/me", {
            jwt: player.jwt,
            body: { settings: { privacy: { analytics: false } } },
        });
        expect(off.status).toBe(200);
        await deliver(event(player, "INITIAL_PURCHASE"));
        await deliver(
            event(player, "CANCELLATION", {
                cancel_reason: "UNSUBSCRIBE",
                event_timestamp_ms: Date.now() + 1,
            }),
        );
        expect(await pro(player)).toMatchObject({ pro: true, status: "cancelled", renews: false });
        expect(await eventNames(player)).toEqual([]);
    });

    it("acknowledges events it doesn't use and players it doesn't know", async () => {
        const player = await makePlayer();
        const test = await deliver(event(player, "TEST"));
        expect(await test.json()).toEqual({ stored: false });
        const anonymous = await deliver({
            ...event(player, "INITIAL_PURCHASE"),
            app_user_id: "$RCAnonymousID:abc",
        });
        expect(await anonymous.json()).toEqual({ stored: false });
        const gone = await deliver({
            ...event(player, "INITIAL_PURCHASE"),
            app_user_id: crypto.randomUUID(),
        });
        expect(await gone.json()).toEqual({ stored: false });
    });
});

describe("analytics", () => {
    it("stores every listed event and nothing once the player turns analytics off", async () => {
        const player = await makePlayer();
        const at = new Date().toISOString();
        const sent = await call("POST", "/v1/events", {
            jwt: player.jwt,
            body: {
                events: [
                    { name: "match_found", props: { mode: "sprint", wait: 4.2, range: 60 }, at },
                    { name: "report_sent", props: { reason: "cheating" }, at },
                ],
            },
        });
        expect(sent.status).toBe(204);
        expect(await eventNames(player)).toEqual(["match_found", "report_sent"]);
        const unknown = await call("POST", "/v1/events", {
            jwt: player.jwt,
            body: { events: [{ name: "page_view", at }] },
        });
        expect(unknown.status).toBe(400);
        await call("PATCH", "/v1/me", {
            jwt: player.jwt,
            body: { settings: { privacy: { analytics: false } } },
        });
        await call("POST", "/v1/events", {
            jwt: player.jwt,
            body: { events: [{ name: "app_open", at }] },
        });
        expect(await eventNames(player)).toEqual(["match_found", "report_sent"]);
    });
});
