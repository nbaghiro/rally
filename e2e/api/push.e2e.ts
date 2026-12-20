import { expect, test } from "@playwright/test";

import { addDay } from "@rally/db/progress";
import { addDays, utcDate } from "@rally/rules/calendar";
import { bandFor, weekEnds, weekOf } from "@rally/rules/leagues";

import {
    call,
    database,
    live,
    newPlayer,
    pushesTo,
    runJob,
    serverNow,
    setClock,
    tidy,
    withPushToken,
    type Player,
} from "./rally.ts";

// Push (product.md 4.2) as it lands in the fakes' Expo push sink: each category with its title
// and the deep link it opens, categories a player turned off, and the cap of two reminders a
// local day that transactional pushes skip. League results and report outcomes are checked in
// leagues.e2e.ts and reports.e2e.ts, the trial notice in purchases.e2e.ts.

test.afterEach(tidy);

test("friend requests, acceptances and challenges push with their links within 5 seconds @s4.2 @s4.1", async () => {
    const a = await newPlayer({ prefix: "pusha" });
    const b = await newPlayer({ prefix: "pushb" });
    const [ta, tb] = [await withPushToken(a), await withPushToken(b)];

    await call("POST", "/v1/friends", { jwt: a.jwt, body: { username: b.username } });
    const request = (await pushesTo(tb))[0];
    expect(request).toMatchObject({
        title: "New friend request",
        data: { url: "rally:///friend-requests", category: "friend" },
    });
    await call("POST", `/v1/friends/${a.playerId}/accept`, { jwt: b.jwt, body: {} });
    expect((await pushesTo(ta))[0]).toMatchObject({
        title: "Friend request accepted",
        data: { url: `rally:///u/${b.username}` },
    });

    // B isn't in the app, so the challenge arrives as a push that opens it.
    const la = await live(a);
    const sentAt = Date.now();
    la.send({ type: "challenge", to: b.playerId, mode: "reach", rated: false });
    const sent = await la.next("challengeSent");
    const challenge = (await pushesTo(tb, 2)).find((p) => p.data?.category === "challenge");
    expect(Date.now() - sentAt).toBeLessThan(5_000);
    expect(challenge).toMatchObject({
        title: `${a.username} challenged you`,
        body: "An unrated Reach duel. It expires in a minute.",
        data: { url: `rally:///challenge?id=${String(sent.id)}` },
    });
});

test("a category turned off sends nothing @s4.2 @s5.1", async () => {
    const a = await newPlayer({ prefix: "pushoffa" });
    const b = await newPlayer({ prefix: "pushoffb" });
    const tb = await withPushToken(b);
    await call("PATCH", "/v1/me", {
        jwt: b.jwt,
        body: { settings: { notifications: { friend: false } } },
    });
    await call("POST", "/v1/friends", { jwt: a.jwt, body: { username: b.username } });
    expect(await pushesTo(tb, 1, 1_500)).toEqual([]);
});

async function reminders(player: Player, streakAt: string, dailyAt: string): Promise<void> {
    const reply = await call("PATCH", "/v1/me", {
        jwt: player.jwt,
        body: {
            settings: { notifications: { streak: true, streakAt, daily: true, dailyAt } },
        },
    });
    expect(reply.status).toBe(200);
}

test("streak and daily reminders at the chosen hour, then the cap holds back the league notice @s4.2 @s3.2 @s3.5", async () => {
    // Sunday of a week far ahead, in London's band: the league notice goes 3 hours before the end.
    const band = bandFor(0);
    const far = Date.parse(
        `${addDays(utcDate(Date.now()), 800 + Math.floor(Math.random() * 2000))}T12:00:00Z`,
    );
    const ends = weekEnds(weekOf(far, band), band);
    const notice = ends - 3 * 3_600_000;
    const remindAt = notice - 2 * 3_600_000;
    await setClock(remindAt - 6 * 3_600_000);

    // A league group of six, all in the bottom tier: places 5 and 6 are near the promotion line.
    const players: Player[] = [];
    for (let i = 0; i < 6; i++) players.push(await newPlayer({ prefix: `league${i}` }));
    const now = await serverNow();
    for (const [i, player] of players.entries()) {
        const drills = Array.from({ length: i < 4 ? 3 : 1 }, () => ({
            id: crypto.randomUUID(),
            mode: "sprint",
            template: null,
            startedAt: new Date(now - 60_000).toISOString(),
            ms: [900],
        }));
        await call("POST", "/v1/drills", { jwt: player.jwt, body: { drills } });
    }
    const [capped, notified] = [players[4] as Player, players[5] as Player];
    const tokens = { capped: await withPushToken(capped), notified: await withPushToken(notified) };
    // The capped player played yesterday, so today's streak is at risk, and picks the hour.
    const today = utcDate(remindAt);
    await database().query(addDay(capped.playerId, addDays(today, -1)));
    const hour = new Date(remindAt).toISOString().slice(11, 13);
    await reminders(capped, `${hour}:00`, `${hour}:15`);

    await setClock(remindAt + 30 * 60_000);
    await runJob("hourly");
    const two = await pushesTo(tokens.capped, 2);
    expect(two.map((p) => p.data?.url).sort()).toEqual(["rally:///daily", "rally:///streak"]);
    expect(two.find((p) => p.data?.url === "rally:///streak")?.title).toBe(
        "Your 1-day streak is at risk",
    );
    expect(two.find((p) => p.data?.url === "rally:///daily")?.title).toMatch(
        /^Daily \d+ is ready$/,
    );
    // Once each: the next run that hour sends nothing more.
    await runJob("hourly");
    expect(await pushesTo(tokens.capped, 3, 800)).toHaveLength(2);

    await setClock(notice + 10 * 60_000);
    await runJob("hourly");
    const ending = (await pushesTo(tokens.notified))[0];
    expect(ending).toMatchObject({
        title: "Your league ends in 3 hours",
        data: { url: "rally:///league", category: "leagueEnding" },
    });
    // Two reminders already today: the capped player doesn't get a third.
    expect(await pushesTo(tokens.capped, 3, 800)).toHaveLength(2);
});
