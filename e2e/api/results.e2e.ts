import { expect, test } from "@playwright/test";

import { DuelResult } from "@rally/contract/duel";
import { Lobby, Profile } from "@rally/contract/profile";
import { ratingMismatches } from "@rally/db/ratings";
import { divisionFor } from "@rally/rules/divisions";
import { START, expectedScore, glicko2 } from "@rally/rules/glicko";

import {
    call,
    database,
    enter,
    json,
    newPlayer,
    pair,
    place,
    race,
    rows,
    tidy,
    type Side,
} from "./rally.ts";

// Results (product.md 2.8) and ratings (3.1): the result arrives while the rating is still being
// saved, the numbers are Glicko-2 from packages/rules, they match what Postgres stores and what
// rebuild-ratings recomputes from seats, and the profile and lobby read them back.

test.afterEach(tidy);

test("the result's rating change is the rules package's Glicko-2, saved and rebuilt the same @s2.8 @s3.1", async () => {
    const a = await newPlayer({ prefix: "rateda", ratings: { sprint: 1810 } });
    const b = await newPlayer({ prefix: "ratedb", ratings: { sprint: 1830 } });
    const { matchId } = await pair(a, b, "sprint");
    const [sa, sb] = (await enter(matchId, a, b)) as [Side, Side];
    await race(sa, 0, 20, [sb]);
    const result = DuelResult.parse(await sa.socket.next("result"));
    // The screen shows "Saving your rating" until the write lands.
    expect(result.saving).toBe(true);
    await sa.socket.next("saved", () => true, 15_000);

    const mine = result.seats.find((s) => s.seat === sa.seat);
    const theirs = result.seats.find((s) => s.seat === sb.seat);
    if (!mine || !theirs) throw new Error("Both seats should be in the result.");
    expect(mine.rating).toBe(1810);
    expect(theirs.rating).toBe(1830);
    for (const [me, them, score] of [
        [mine, theirs, 1],
        [theirs, mine, 0],
    ] as const) {
        const before = {
            rating: me.rating as number,
            deviation: me.deviation as number,
            volatility: START.volatility,
        };
        const game = {
            rating: them.rating as number,
            deviation: them.deviation as number,
            score,
        };
        const after = glicko2(before, [game]);
        expect(me.ratingAfter).toBeCloseTo(after.rating, 6);
        expect(me.deviationAfter).toBeCloseTo(after.deviation, 6);
        expect(me.expected).toBeCloseTo(expectedScore(before, game), 6);
    }
    expect(mine.ratingAfter).toBeGreaterThan(1810);
    expect(theirs.ratingAfter).toBeLessThan(1830);

    // Postgres holds the same numbers in seats and in the ratings cache.
    const seats = await rows(
        "select player_id, rating_after from seats where match_id = $1 order by seat",
        [matchId],
    );
    const stored = await rows(
        "select player_id, rating from ratings where mode = 'sprint' and player_id = any($1)",
        [[a.playerId, b.playerId]],
    );
    for (const seat of seats) {
        const cached = stored.find((r) => r.player_id === seat.player_id);
        expect(Number(cached?.rating)).toBeCloseTo(Number(seat.rating_after), 6);
    }
    // rebuild-ratings recomputes the cache from seats and audits and finds nothing out of step.
    const mismatches = await ratingMismatches(database());
    expect(
        mismatches.filter((m) => m.playerId === a.playerId || m.playerId === b.playerId),
    ).toEqual([]);

    // The profile and the lobby read the new rating back, provisional for a new player.
    const profile = await json(await call("GET", "/v1/players/me", { jwt: a.jwt }), Profile);
    const sprint = profile.modes.find((m) => m.mode === "sprint");
    // Ratings are stored to four decimal places.
    expect(sprint?.rating).toBeCloseTo(mine.ratingAfter as number, 3);
    expect(sprint?.games).toBe(1);
    expect(sprint?.provisional).toBe(true);
    expect(sprint?.division).toBeNull();
    const lobby = await json(await call("GET", "/v1/lobby", { jwt: a.jwt }), Lobby);
    const card = lobby.modes.find((m) => m.mode === "sprint");
    expect(card?.lastChange).toBeCloseTo((mine.ratingAfter as number) - 1810, 3);
});

test("a placed player's division follows the rules package's floors @s3.1", async () => {
    const me = await newPlayer({ prefix: "placed" });
    const rival = await newPlayer({ prefix: "rival" });
    await place(me.playerId, rival.playerId, 1650);
    const profile = await json(await call("GET", "/v1/players/me", { jwt: me.jwt }), Profile);
    const sprint = profile.modes.find((m) => m.mode === "sprint");
    expect(sprint).toMatchObject({ games: 10, provisional: false, rating: 1650 });
    expect(sprint?.division).toBe(divisionFor(1650));
    expect(sprint?.nextDivision?.points).toBeGreaterThan(0);
    expect(profile.overall?.rating).toBeCloseTo(1650, 6);
});
