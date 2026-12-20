import { expect, test } from "@playwright/test";

import { Me } from "@rally/contract/account";
import { EVENT_NAMES } from "@rally/contract/events";

import {
    call,
    errorCode,
    json,
    live,
    mailTo,
    newAccount,
    newPlayer,
    rows,
    runJob,
    serverNow,
    setClock,
    sprintWin,
    subjectsTo,
    tidy,
    type Player,
} from "./rally.ts";

// The account and privacy settings (product.md 5.1, 5.2, 6.3), each enforced by the Worker rather
// than the app: who may challenge, who may find you, the boards, analytics, the teen defaults,
// and deletion that leaves no row behind.

test.afterEach(tidy);

async function me(player: Player): Promise<Me> {
    return json(await call("GET", "/v1/me", { jwt: player.jwt }), Me);
}

async function patch(player: Player, body: Record<string, unknown>) {
    return call("PATCH", "/v1/me", { jwt: player.jwt, body });
}

test("settings persist, merge field by field, and challenges off is refused by the server @s5.1 @s2.10", async () => {
    const a = await newPlayer({ prefix: "settingsa" });
    const b = await newPlayer({ prefix: "settingsb" });
    const set = await patch(a, {
        settings: { keypad: { hand: "left" }, palette: "blue", privacy: { challenges: "friends" } },
    });
    expect(set.status).toBe(200);
    await patch(a, { settings: { keypad: { size: "large" } } });
    const saved = (await me(a)).settings;
    expect(saved.keypad).toEqual({ hand: "left", layout: "phone", size: "large" });
    expect(saved.palette).toBe("blue");
    expect(saved.privacy.challenges).toBe("friends");
    expect(await errorCode(await patch(a, { settings: { keypad: { hand: "middle" } } }))).toBe(
        "bad_request",
    );

    // B isn't a friend: the challenge is refused.
    const lb = await live(b);
    lb.send({ type: "challenge", to: a.playerId, mode: "sprint", rated: false });
    expect((await lb.next("error")).code).toBe("challenges_off");
    await patch(a, { settings: { privacy: { challenges: "nobody" } } });
    await call("POST", "/v1/friends", { jwt: a.jwt, body: { username: b.username } });
    await call("POST", `/v1/friends/${a.playerId}/accept`, { jwt: b.jwt, body: {} });
    lb.send({ type: "challenge", to: a.playerId, mode: "sprint", rated: false });
    expect((await lb.next("error", (m) => m.code === "challenges_off")).code).toBe(
        "challenges_off",
    );
});

test("a teen account starts with challenges from friends and unfindable, locked until 16 @s5.2 @s5.1", async () => {
    const year = new Date(await serverNow()).getUTCFullYear();
    const teen = await newAccount("teen", { born: `${year - 15}-01` });
    const settings = (await me(teen)).settings;
    expect(settings.privacy).toMatchObject({ challenges: "friends", findable: false });
    const opened = await patch(teen, { settings: { privacy: { findable: true } } });
    expect(await errorCode(opened)).toBe("forbidden");
    // Other settings stay theirs to change.
    expect((await patch(teen, { settings: { sounds: false } })).status).toBe(200);
    const adult = await newAccount("adult");
    expect((await me(adult)).settings.privacy).toMatchObject({
        challenges: "everyone",
        findable: true,
    });
    // Under 13 is refused at the gate.
    const child = await call("POST", "/v1/auth/sign-up", {
        jwt: adult.jwt,
        body: {
            session: adult.session,
            born: `${year - 10}-01`,
            username: "tinyracer",
            timezone: "UTC",
        },
    });
    expect(child.status).toBeGreaterThanOrEqual(400);
});

test("every analytics event is stored, an unknown one is refused, and opting out stores none @s6.3 @s5.1", async () => {
    const player = await newPlayer({ prefix: "events" });
    const at = new Date(await serverNow()).toISOString();
    const events = EVENT_NAMES.map((name) => ({ name, props: { screen: "lobby", n: 1 }, at }));
    const sent = await call("POST", "/v1/events", { jwt: player.jwt, body: { events } });
    expect(sent.status).toBe(204);
    const stored = await rows("select name, props from events where player_id = $1", [
        player.playerId,
    ]);
    expect(stored.map((r) => r.name).sort()).toEqual([...EVENT_NAMES].sort());
    expect(stored[0]?.props).toEqual({ screen: "lobby", n: 1 });

    const unknown = await call("POST", "/v1/events", {
        jwt: player.jwt,
        body: { events: [{ name: "screen_scrolled", at }] },
    });
    expect(await errorCode(unknown)).toBe("bad_request");
    const nested = await call("POST", "/v1/events", {
        jwt: player.jwt,
        body: { events: [{ name: "app_open", props: { who: { email: "x@y.z" } }, at }] },
    });
    expect(await errorCode(nested)).toBe("bad_request");

    await patch(player, { settings: { privacy: { analytics: false } } });
    const off = await call("POST", "/v1/events", { jwt: player.jwt, body: { events } });
    expect(off.status).toBe(204);
    const after = await rows("select count(*)::int as n from events where player_id = $1", [
        player.playerId,
    ]);
    expect(after[0]?.n).toBe(EVENT_NAMES.length);
});

/** Every uuid column in the schema that holds this id, as `table.column`. */
async function mentions(id: string): Promise<string[]> {
    const columns = await rows(
        `select c.table_name, c.column_name from information_schema.columns c
            join information_schema.tables t
                on t.table_name = c.table_name and t.table_schema = c.table_schema
            where c.table_schema = 'public' and c.data_type = 'uuid'
                and t.table_type = 'BASE TABLE'`,
    );
    const found: string[] = [];
    for (const { table_name: table, column_name: column } of columns) {
        const hit = await rows(
            `select 1 from "${String(table)}" where "${String(column)}" = $1 limit 1`,
            [id],
        );
        if (hit.length > 0) found.push(`${String(table)}.${String(column)}`);
    }
    return found;
}

test("deleting an account deactivates it at once and leaves no row behind after 30 days @s5.1 @s4.2", async () => {
    const leaver = await newAccount("leaving");
    const rival = await newPlayer({ prefix: "stays" });
    await call("POST", "/v1/friends", { jwt: leaver.jwt, body: { username: rival.username } });
    await call("POST", "/v1/drills", {
        jwt: leaver.jwt,
        body: {
            drills: [
                {
                    id: crypto.randomUUID(),
                    mode: "sprint",
                    template: null,
                    startedAt: new Date((await serverNow()) - 60_000).toISOString(),
                    ms: [900],
                },
            ],
        },
    });
    // A rated duel against a player who stays, so the match record must outlive the account.
    const { matchId } = await sprintWin(rival, leaver);
    expect((await mentions(leaver.playerId)).length).toBeGreaterThan(0);

    const reply = await call("DELETE", "/v1/me", {
        jwt: leaver.jwt,
        body: { confirm: true, session: leaver.session },
    });
    const { deletesAt } = (await reply.json()) as { deletesAt: string };
    expect(Date.parse(deletesAt) - (await serverNow())).toBeGreaterThan(29 * 86_400_000);
    await mailTo(leaver.email, (m) =>
        m.subject.startsWith("Your Rally account will be deleted on"),
    );
    expect(await subjectsTo(leaver.email)).toEqual(
        expect.arrayContaining([expect.stringMatching(/^Your Rally account will be deleted on/)]),
    );
    expect(await errorCode(await call("GET", "/v1/me", { jwt: leaver.jwt }))).toMatch(
        /unauthorized|account_deleted|not_found/,
    );

    await setClock(Date.parse(deletesAt) + 3_600_000);
    const steps = await runJob("nightly");
    expect(steps.some((s) => /^deleted [1-9]\d* accounts/.test(s))).toBe(true);
    expect(await mentions(leaver.playerId)).toEqual([]);
    // The rival's own match is untouched.
    expect(await rows("select 1 from matches where id = $1", [matchId])).toHaveLength(1);
});

test("exporting my data emails a JSON file @s5.1", async () => {
    const player = await newAccount("export");
    const reply = await call("POST", "/v1/me/export", { jwt: player.jwt, body: {} });
    expect(reply.status).toBe(200);
    const exported = await mailTo(player.email, (m) => m.subject === "Your Rally data");
    expect(exported.text).toContain(player.username);
});
