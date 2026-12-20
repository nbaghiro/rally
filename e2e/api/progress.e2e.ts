import { expect, test } from "@playwright/test";

import { DailyResult } from "@rally/contract/daily";
import { HistoryPage, MatchRecord } from "@rally/contract/history";
import { Leaderboard } from "@rally/contract/leaderboard";
import { Profile } from "@rally/contract/profile";
import { ProView } from "@rally/contract/purchases";
import { addOutage } from "@rally/db/progress";
import { addDays, utcDate } from "@rally/rules/calendar";
import { XP, level } from "@rally/rules/xp";

import {
    FAKES,
    call,
    database,
    errorCode,
    json,
    newPlayer,
    place,
    playedRated,
    rows,
    serverNow,
    setClock,
    signInAgain,
    solution,
    sprintWin,
    tidy,
    until,
    type Player,
} from "./rally.ts";

// Progress as one player builds it over HTTP (product.md 2.13, 2.14, 3.1, 3.3 to 3.6): practice
// synced after being offline, history with the free limit and Pro, profiles with the head to
// head, streaks with a freeze and an outage, XP with its caps and levels, and the boards.

test.afterEach(tidy);

async function profile(player: Player, of = "me"): Promise<Profile> {
    return json(await call("GET", `/v1/players/${of}`, { jwt: player.jwt }), Profile);
}

function drill(startedAt: string, mode = "sprint") {
    return { id: crypto.randomUUID(), mode, template: 3, startedAt, ms: [900, null, 1100] };
}

test("drills played offline sync once, each counted on its own day, and XP caps drills at 30 a day @s2.13 @s3.6", async () => {
    const me = await newPlayer({ prefix: "drills" });
    const now = await serverNow();
    const twoDaysAgo = new Date(now - 2 * 86_400_000).toISOString();
    const today = new Date(now - 60_000).toISOString();
    // Eight drills today and two from two days ago, kept on the device and sent in one batch.
    const batch = [
        ...Array.from({ length: 8 }, () => drill(today)),
        drill(twoDaysAgo, "reach"),
        drill(twoDaysAgo, "recall"),
    ];
    const first = await call("POST", "/v1/drills", { jwt: me.jwt, body: { drills: batch } });
    expect(await first.json()).toEqual({ stored: 10 });
    const again = await call("POST", "/v1/drills", { jwt: me.jwt, body: { drills: batch } });
    expect(await again.json()).toEqual({ stored: 0 });
    // A start further back than 7 days is clamped to 7 days ago.
    const old = drill("2020-01-01T00:00:00Z");
    await call("POST", "/v1/drills", { jwt: me.jwt, body: { drills: [old] } });
    const [stored] = await rows("select started_at from drills where id = $1", [old.id]);
    expect(now - Date.parse(String(stored?.started_at))).toBeLessThanOrEqual(
        7 * 86_400_000 + 60_000,
    );

    // Today's eight drills reach the 30 XP cap; the two days earlier and the clamped one add 15.
    const xp = XP.drillDailyCap + 3 * XP.drill;
    const mine = await profile(me);
    expect(mine.level.xp).toBe(xp);
    expect(mine.level).toMatchObject({ level: level(xp).level, into: level(xp).into });
});

test("the daily, five a day, drills and a rated win add up to XP and the level @s3.6 @s2.11", async () => {
    const me = await newPlayer({ prefix: "xp", ratings: { sprint: 1990 } });
    const rival = await newPlayer({ prefix: "xprival", ratings: { sprint: 1990 } });
    const day = utcDate(await serverNow());
    const opened = await call("POST", "/v1/daily/open", { jwt: me.jwt, body: { day } });
    const puzzle = ((await opened.json()) as { puzzle: { tiles: number[]; target: number } })
        .puzzle;
    const done = await json(
        await call("POST", "/v1/daily/close", {
            jwt: me.jwt,
            body: {
                day,
                path: solution(puzzle.tiles, puzzle.target),
                gaveUp: false,
                five: [800, 900, 1000, null, 1200],
            },
        }),
        DailyResult,
    );
    expect(done.solved).toBe(true);
    const daily = XP.dailySolved + 4 * XP.fiveCorrect;
    expect((await profile(me)).level).toMatchObject({ xp: daily, level: 1 });

    const now = await serverNow();
    const drills = Array.from({ length: 7 }, () => drill(new Date(now - 60_000).toISOString()));
    await call("POST", "/v1/drills", { jwt: me.jwt, body: { drills } });
    expect((await profile(me)).level.xp).toBe(daily + XP.drillDailyCap);

    // A rated win against a live player adds 20.
    await sprintWin(me, rival);
    const xp = daily + XP.drillDailyCap + XP.rated + XP.win;
    const after = await profile(me);
    expect(after.level).toMatchObject({ xp, level: level(xp).level, into: level(xp).into });
    expect((await profile(rival)).level.xp).toBe(XP.rated);
});

test("history lists every duel, opens the last 20 for free and all of them with Pro @s2.14 @s5.5", async () => {
    const me = await newPlayer({ prefix: "history", ratings: { sprint: 2060 } });
    const other = await newPlayer({ prefix: "histother", ratings: { sprint: 2060 } });
    await playedRated(me.playerId, (await newPlayer({ prefix: "histold" })).playerId, 21);
    const { matchId } = await sprintWin(me, other);

    const page = await json(
        await call("GET", "/v1/history?limit=30", { jwt: me.jwt }),
        HistoryPage,
    );
    expect(page.items).toHaveLength(22);
    expect(page.items[0]).toMatchObject({ matchId, kind: "queue", result: "won", openable: true });
    expect(page.items.filter((h) => h.openable)).toHaveLength(20);
    const oldest = page.items.at(-1);
    expect(oldest?.openable).toBe(false);
    const refused = await call("GET", `/v1/matches/${oldest?.matchId}`, { jwt: me.jwt });
    expect(await errorCode(refused)).toBe("pro_required");

    const firstPage = await json(
        await call("GET", "/v1/history?limit=5", { jwt: me.jwt }),
        HistoryPage,
    );
    expect(firstPage.items).toHaveLength(5);
    const next = await json(
        await call(
            "GET",
            `/v1/history?limit=5&cursor=${encodeURIComponent(firstPage.next ?? "")}`,
            {
                jwt: me.jwt,
            },
        ),
        HistoryPage,
    );
    expect(next.items[0]?.matchId).toBe(page.items[5]?.matchId);
    const reach = await json(
        await call("GET", "/v1/history?mode=reach", { jwt: me.jwt }),
        HistoryPage,
    );
    expect(reach.items).toEqual([]);
    const casual = await json(
        await call("GET", "/v1/history?rated=false", { jwt: me.jwt }),
        HistoryPage,
    );
    expect(casual.items).toEqual([]);

    await fetch(`${FAKES}/revenuecat/send`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "INITIAL_PURCHASE", app_user_id: me.playerId }),
    });
    await until(
        async () => ProView.parse(await (await call("GET", "/v1/pro", { jwt: me.jwt })).json()),
        (pro) => pro.pro,
    );
    const pro = await json(await call("GET", "/v1/history?limit=30", { jwt: me.jwt }), HistoryPage);
    expect(pro.items.every((h) => h.openable)).toBe(true);
    const record = await json(
        await call("GET", `/v1/matches/${oldest?.matchId}`, { jwt: me.jwt }),
        MatchRecord,
    );
    expect(record.kind).toBe("friend");
});

test("another player's profile has the head to head and no streak calendar @s3.4 @s3.1", async () => {
    const a = await newPlayer({ prefix: "profa", ratings: { sprint: 2080 } });
    const b = await newPlayer({ prefix: "profb", ratings: { sprint: 2080 } });
    const { matchId } = await sprintWin(a, b);
    const seen = await profile(b, a.username);
    expect(seen.player).toEqual({ id: a.playerId, username: a.username });
    expect(seen.relation).toEqual({
        friend: "none",
        headToHead: { won: 0, lost: 1, drew: 0 },
        canChallenge: true,
    });
    // Another player's calendar is never shown, only the length; the duel counts for today.
    expect(seen.streak).toEqual({ current: 1 });
    expect(seen.recent[0]).toMatchObject({ matchId, result: "won", mode: "sprint" });
    const own = await profile(a);
    expect(own.relation).toBeNull();
    expect(own.duels).toBe(1);
    expect("days" in own.streak && own.streak.days).toHaveLength(30);
    // Turning challenges off shows on the other side's profile.
    await call("PATCH", "/v1/me", {
        jwt: a.jwt,
        body: { settings: { privacy: { challenges: "nobody" } } },
    });
    expect((await profile(b, a.username)).relation?.canChallenge).toBe(false);
});

/** Plays the day's daily, at noon UTC on `day`, as the player signed in again then. */
async function playDay(player: Player, day: string): Promise<Player> {
    await setClock(Date.parse(`${day}T12:00:00Z`));
    const me = await signInAgain(player);
    const opened = await call("POST", "/v1/daily/open", { jwt: me.jwt, body: { day } });
    expect(opened.status).toBe(200);
    const closed = await call("POST", "/v1/daily/close", {
        jwt: me.jwt,
        body: { day, path: [], gaveUp: true, five: [null, null, null, null, null] },
    });
    expect(closed.status).toBe(200);
    return me;
}

async function streak(player: Player) {
    const view = (await profile(player)).streak;
    if (!("days" in view)) throw new Error("Your own profile shows the streak calendar.");
    return view;
}

test("a streak earns a freeze at 7 days, uses it on a missed day, and an outage protects another @s3.5", async () => {
    // Days far ahead, different on each run, so nothing else touches them.
    const start = addDays(utcDate(Date.now()), 3000 + Math.floor(Math.random() * 3000));
    const day = (n: number) => addDays(start, n);
    await setClock(Date.parse(`${start}T08:00:00Z`));
    let me = await newPlayer({ prefix: "streak" });
    for (let n = 0; n < 7; n++) me = await playDay(me, day(n));
    expect(await streak(me)).toMatchObject({ current: 7, freezes: 1, playedToday: true });

    // Day 7 missed: the freeze covers it, and the streak goes on without counting it.
    me = await playDay(me, day(8));
    const frozen = await streak(me);
    expect(frozen).toMatchObject({ current: 8, freezes: 0 });
    expect(frozen.used).toEqual([day(7)]);
    expect(frozen.days.at(-2)).toBe("frozen");

    // Day 9 missed during an outage of more than an hour: protected without a freeze.
    await database().query(addOutage(`${day(9)}T01:00:00.000Z`, `${day(9)}T03:30:00.000Z`));
    me = await playDay(me, day(10));
    const covered = await streak(me);
    expect(covered.current).toBe(frozen.current + 1);
    expect(covered.freezes).toBe(0);
    expect(covered.used).toEqual([day(7)]);

    // Two days missed with no freeze left ends it.
    me = await playDay(me, day(13));
    expect(await streak(me)).toMatchObject({ current: 1, longest: covered.current });
});

test("country boards rank placed players, skip a hidden one and say why a player is missing @s3.3 @s5.1", async () => {
    const countries = ["IS", "LU", "MT", "MC", "LI", "AD", "SM", "FO", "GL", "BT", "NR", "TV"];
    const country = countries[Math.floor(Math.random() * countries.length)] as string;
    const [top, second, hidden, fresh, filler] = [
        await newPlayer({ prefix: "top", country }),
        await newPlayer({ prefix: "second", country }),
        await newPlayer({ prefix: "hidden", country }),
        await newPlayer({ prefix: "fresh", country }),
        await newPlayer({ prefix: "filler", country: "NO" }),
    ];
    await place(top.playerId, filler.playerId, 2390);
    await place(second.playerId, filler.playerId, 2290);
    await place(hidden.playerId, filler.playerId, 2340);
    const off = await call("PATCH", "/v1/me", {
        jwt: hidden.jwt,
        body: { settings: { privacy: { leaderboards: false } } },
    });
    expect(off.status).toBe(200);

    const board = await json(
        await call("GET", `/v1/leaderboards/sprint?scope=country&country=${country}`, {
            jwt: second.jwt,
        }),
        Leaderboard,
    );
    const ids = board.rows.map((r) => r.player.id);
    expect(ids.indexOf(top.playerId)).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(top.playerId)).toBeLessThan(ids.indexOf(second.playerId));
    expect(ids).not.toContain(hidden.playerId);
    expect(board.you?.rank).toBe(board.rows.find((r) => r.player.id === second.playerId)?.rank);
    const global = await json(
        await call("GET", "/v1/leaderboards/sprint", { jwt: hidden.jwt }),
        Leaderboard,
    );
    expect(global.you).toBeNull();
    expect(global.ineligible).toBe("hidden");
    const provisional = await json(
        await call("GET", "/v1/leaderboards/sprint?scope=country", { jwt: fresh.jwt }),
        Leaderboard,
    );
    expect(provisional.ineligible).toBe("provisional");
    const facts = await rows("select count(*)::int as n from ratings where player_id = $1", [
        hidden.playerId,
    ]);
    expect(facts[0]?.n).toBe(1);
});
