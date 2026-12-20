import { expect, test } from "@playwright/test";

import { ProView } from "@rally/contract/purchases";

import {
    call,
    errorCode,
    json,
    newPlayer,
    pushesTo,
    rows,
    runJob,
    serverNow,
    setClock,
    storeEvent,
    tidy,
    withPushToken,
    type Player,
} from "./rally.ts";

// Pro (product.md 5.5) as the store's webhooks reach the Worker through the fakes' RevenueCat
// stand-in: a purchase turns it on, a refund turns it off, a billing issue keeps it through the
// grace period, and a trial is told two days before it ends.

test.afterEach(tidy);

const DAY = 86_400_000;

async function pro(player: Player): Promise<ProView> {
    return json(await call("GET", "/v1/pro", { jwt: player.jwt }), ProView);
}

async function custom(player: Player) {
    return call("POST", "/v1/rooms", {
        jwt: player.jwt,
        body: { settings: { mode: "sprint", templates: [1, 2] } },
    });
}

test("a purchase turns Pro on and a refund turns it off @s5.5 @s6.3", async () => {
    const me = await newPlayer({ prefix: "buyer" });
    expect(await pro(me)).toMatchObject({ pro: false, status: "none", trialAvailable: true });
    expect(await errorCode(await custom(me))).toBe("pro_required");

    const at = await serverNow();
    await storeEvent({ type: "INITIAL_PURCHASE", app_user_id: me.playerId, at_ms: at });
    const on = await pro(me);
    expect(on).toMatchObject({ pro: true, status: "active", renews: true, trialAvailable: false });
    expect(Date.parse(on.expiresAt ?? "")).toBeGreaterThan(at + 300 * DAY);
    expect((await custom(me)).status).toBe(200);
    // A repeated delivery of the same event changes nothing.
    const sent = await storeEvent({ type: "RENEWAL", app_user_id: me.playerId, at_ms: at + 1 });
    const id = (sent.event as { id: string }).id;
    await storeEvent({ type: "RENEWAL", app_user_id: me.playerId, at_ms: at + 1, id });
    const stored = await rows("select count(*)::int as n from purchases where player_id = $1", [
        me.playerId,
    ]);
    expect(stored[0]?.n).toBe(2);

    await storeEvent({ type: "REFUND", app_user_id: me.playerId, at_ms: at + 2 });
    expect(await pro(me)).toMatchObject({ pro: false, status: "ended" });
    expect(await errorCode(await custom(me))).toBe("pro_required");
    const written = await rows("select name from events where player_id = $1 order by at", [
        me.playerId,
    ]);
    expect(written.map((r) => r.name)).toEqual(expect.arrayContaining(["renewal", "refund"]));
});

test("a billing issue keeps Pro through the grace period, then ends it @s5.5", async () => {
    const me = await newPlayer({ prefix: "grace" });
    const at = await serverNow();
    await storeEvent({ type: "INITIAL_PURCHASE", app_user_id: me.playerId, at_ms: at - 40 * DAY });
    await storeEvent({ type: "BILLING_ISSUE", app_user_id: me.playerId, at_ms: at });
    const grace = await pro(me);
    expect(grace).toMatchObject({ pro: true, status: "grace" });
    // Pro is worked out on the database's clock, so a grace period that ended is sent dated.
    const lapsed = await newPlayer({ prefix: "lapsed" });
    await storeEvent({
        type: "INITIAL_PURCHASE",
        app_user_id: lapsed.playerId,
        at_ms: at - 60 * DAY,
    });
    await storeEvent({ type: "BILLING_ISSUE", app_user_id: lapsed.playerId, at_ms: at - 17 * DAY });
    expect(await pro(lapsed)).toMatchObject({ pro: false, status: "ended" });
});

test("a trial is Pro for 7 days and is told 2 days before it ends @s5.5 @s4.2", async () => {
    const me = await newPlayer({ prefix: "trial" });
    const token = await withPushToken(me);
    const at = await serverNow();
    await storeEvent({ type: "TRIAL", app_user_id: me.playerId, at_ms: at });
    const trial = await pro(me);
    expect(trial).toMatchObject({ pro: true, status: "trial", trialAvailable: false });
    const ends = Date.parse(trial.expiresAt ?? "");
    expect(ends - at).toBe(7 * DAY);

    // The hourly job in the hour that starts 48 hours before the end.
    await setClock(ends - 48.5 * 3_600_000);
    await runJob("hourly");
    expect((await pushesTo(token))[0]).toMatchObject({
        title: "Your Pro trial ends in 2 days",
        data: { url: "rally:///settings/subscription", category: "trial" },
    });
    const old = await newPlayer({ prefix: "oldtrial" });
    await storeEvent({ type: "TRIAL", app_user_id: old.playerId, at_ms: at - 8 * DAY });
    expect(await pro(old)).toMatchObject({ pro: false, status: "ended", trialAvailable: false });
});

test("the webhook refuses a request without RevenueCat's authorization @s5.5", async () => {
    const reply = await call("POST", "/v1/purchases/webhook", {
        body: { api_version: "1.0", event: { id: "x", type: "TEST", app_user_id: "x" } },
    });
    expect(reply.status).toBe(401);
});
