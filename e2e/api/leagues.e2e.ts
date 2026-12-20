import { expect, test } from "@playwright/test";

import { League } from "@rally/contract/league";
import { addDays, utcDate } from "@rally/rules/calendar";
import { bandFor, weekEnds, weekOf, weekStarts } from "@rally/rules/leagues";

import {
    call,
    json,
    newPlayer,
    pushesTo,
    rows,
    runJob,
    serverNow,
    setClock,
    signInAgain,
    tidy,
    withPushToken,
    type Player,
} from "./rally.ts";

// Weekly leagues (product.md 3.2) for two players in different timezone bands: each joins on the
// week's first XP, and the hourly job settles each band's group when that band's week ends, so
// Tokyo's week is settled hours before London's, with the result pushed to each player.

test.afterEach(tidy);

async function league(player: Player): Promise<League> {
    return json(await call("GET", "/v1/league", { jwt: player.jwt }), League);
}

async function earn(player: Player): Promise<void> {
    const drill = {
        id: crypto.randomUUID(),
        mode: "sprint",
        template: null,
        startedAt: new Date((await serverNow()) - 60_000).toISOString(),
        ms: [800, 900],
    };
    const reply = await call("POST", "/v1/drills", { jwt: player.jwt, body: { drills: [drill] } });
    expect(await reply.json()).toEqual({ stored: 1 });
}

async function moves(player: Player, week: string): Promise<unknown[]> {
    const found = await rows(
        `select m.move from members m join leagues l on l.id = m.league_id
            where m.player_id = $1 and l.week = $2`,
        [player.playerId, week],
    );
    return found.map((r) => r.move);
}

test("settles each timezone band's league when that band's week ends @s3.2 @s4.2", async () => {
    // Wednesday noon in London's band of a week far ahead, so the groups are this run's alone.
    const london = bandFor(0);
    const tokyo = bandFor(9 * 3_600_000);
    expect(tokyo).not.toBe(london);
    const ahead = Date.parse(
        `${addDays(utcDate(Date.now()), 700 + Math.floor(Math.random() * 2000))}T12:00:00Z`,
    );
    const week = weekOf(ahead, london);
    await setClock(weekStarts(week, london) + 2.5 * 86_400_000);

    let uk = await newPlayer({ prefix: "leagueuk", timezone: "Europe/London" });
    let jp = await newPlayer({ prefix: "leaguejp", timezone: "Asia/Tokyo" });
    const tokens = { uk: await withPushToken(uk), jp: await withPushToken(jp) };
    expect((await league(uk)).state).toBe("none");
    await earn(uk);
    await earn(jp);
    const [ukLeague, jpLeague] = [await league(uk), await league(jp)];
    expect(ukLeague).toMatchObject({ state: "open", band: london, tier: 0 });
    expect(jpLeague).toMatchObject({ state: "open", band: tokyo, tier: 0 });
    expect(ukLeague.rows.find((r) => r.player.id === uk.playerId)?.points).toBe(5);
    expect(Date.parse(jpLeague.endsAt)).toBeLessThan(Date.parse(ukLeague.endsAt));
    expect(Date.parse(ukLeague.endsAt)).toBe(weekEnds(ukLeague.week, london));

    // Ten minutes after Tokyo's week ends: Tokyo's group settles and London's doesn't.
    await setClock(weekEnds(jpLeague.week, tokyo) + 10 * 60_000);
    const steps = await runJob("hourly");
    expect(steps.some((s) => s.startsWith("settled"))).toBe(true);
    expect(await moves(jp, jpLeague.week)).toEqual([expect.any(Number)]);
    expect(await moves(uk, ukLeague.week)).toEqual([null]);
    const jpPush = (await pushesTo(tokens.jp))[0];
    expect(jpPush?.title).toMatch(/^You moved up to |^You stayed in /);
    expect(jpPush?.data?.url).toBe("rally:///league");
    uk = await signInAgain(uk);
    expect((await league(uk)).state).toBe("open");

    // And London's after its own week ends.
    await setClock(weekEnds(ukLeague.week, london) + 10 * 60_000);
    await runJob("hourly");
    expect(await moves(uk, ukLeague.week)).toEqual([expect.any(Number)]);
    expect((await pushesTo(tokens.uk))[0]?.data?.url).toBe("rally:///league");
    // The next week shows last week's outcome once.
    jp = await signInAgain(jp);
    const next = await league(jp);
    expect(next.lastMove?.week).toBe(jpLeague.week);
    // Running the job again settles nothing twice.
    await runJob("hourly");
    expect(await pushesTo(tokens.jp, 2, 500)).toHaveLength(1);
});
