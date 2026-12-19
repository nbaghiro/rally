import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { addMatch, addPlayer, DAY, iso, testDatabase, type TestDatabase } from "./fixtures.ts";
import { matchId, matchWrite, type MatchWrite } from "./matches.ts";
import {
    modeFacts,
    ratingMismatches,
    ratingsFor,
    rebuildRatings,
    rebuiltRatings,
    setRating,
} from "./ratings.ts";

let t: TestDatabase;
const now = Date.now();

beforeAll(async () => {
    t = await testDatabase();
});
afterAll(() => t.drop());

function duel(a: string, b: string, at: number, ra: number, rb: number): MatchWrite {
    return {
        id: matchId(at - 90_000),
        mode: "sprint",
        kind: "queue",
        rated: true,
        seed: 99,
        generator: 1,
        settings: {},
        room: null,
        colo: "BOM",
        startedAt: iso(at - 90_000),
        endedAt: iso(at),
        ending: "finished",
        seats: [
            {
                seat: 0,
                playerId: a,
                ghost: null,
                result: 1,
                rating: ra,
                deviation: 80,
                ratingAfter: ra + 9.5,
                deviationAfter: 78.25,
                volatilityAfter: 0.0599,
                suspicion: 0.01,
                answers: [{ idx: 0, template: 1, ms: 900, wrong: 0, value: null }],
            },
            {
                seat: 1,
                playerId: b,
                ghost: null,
                result: 0,
                rating: rb,
                deviation: 80,
                ratingAfter: rb - 9.5,
                deviationAfter: 78.25,
                volatilityAfter: 0.0601,
                suspicion: 0.02,
                answers: [{ idx: 0, template: 1, ms: null, wrong: 3, value: null }],
            },
        ],
        ratings: [
            { playerId: a, rating: ra + 9.5, deviation: 78.25, volatility: 0.0599 },
            { playerId: b, rating: rb - 9.5, deviation: 78.25, volatility: 0.0601 },
        ],
        days: [
            { playerId: a, day: "2026-12-01" },
            { playerId: b, day: "2026-12-01" },
        ],
    };
}

describe("the match write", () => {
    it("is idempotent: a retried write leaves one of everything", async () => {
        const a = await addPlayer(t.db, "write_a");
        const b = await addPlayer(t.db, "write_b");
        const write = duel(a, b, now - DAY, 1400, 1410);
        await t.db.transaction(matchWrite(write));
        await t.db.transaction(matchWrite(write));
        const { rows } = await t.db.query({
            text: `select (select count(*) from matches where id = $1)::integer as matches,
                (select count(*) from seats where match_id = $1)::integer as seats,
                (select count(*) from answers where match_id = $1)::integer as answers,
                (select count(*) from days where player_id in ($2, $3))::integer as days`,
            values: [write.id, a, b],
        });
        expect(rows[0]).toEqual({ matches: 1, seats: 2, answers: 2, days: 2 });
        const [ra] = await ratingsFor(t.db, [a], "sprint");
        expect(ra).toMatchObject({ rating: 1409.5, deviation: 78.25 });
    });

    it("never moves a rating back past a later game", async () => {
        const a = await addPlayer(t.db, "order_a");
        const b = await addPlayer(t.db, "order_b");
        const late = duel(a, b, now - DAY, 1500, 1500);
        const early = duel(a, b, now - 2 * DAY, 1400, 1400);
        await t.db.transaction(matchWrite(late));
        await t.db.transaction(matchWrite(early));
        const [ra] = await ratingsFor(t.db, [a], "sprint");
        expect(ra?.rating).toBe(1509.5);
    });
});

describe("rebuild-ratings", () => {
    it("matches the ratings table after games, a ghost duel and an admin reset", async () => {
        const a = await addPlayer(t.db, "rebuild_a");
        const b = await addPlayer(t.db, "rebuild_b");
        for (let i = 0; i < 5; i++) {
            await t.db.transaction(
                matchWrite(duel(a, b, now - (10 - i) * DAY, 1300 + i * 9.5, 1300 - i * 9.5)),
            );
        }
        const recorded = await addMatch(t.db, {
            at: now - 4 * DAY,
            sides: [{ playerId: b, result: 1, rating: 1300, after: 1301 }],
        });
        await addMatch(t.db, {
            at: now - 3 * DAY,
            kind: "ghost",
            sides: [
                { playerId: a, result: 1, rating: 1347.5, after: 1352 },
                { playerId: null, ghost: { matchId: recorded, seat: 0 } },
            ],
        });
        await t.db.transaction(
            setRating({
                staff: "admin@rally.test",
                action: "rating.reset",
                playerId: b,
                mode: "sprint",
                rating: 1250,
                deviation: 120,
                volatility: 0.06,
                reason: "Confirmed sandbagging",
                at: iso(now - 2 * DAY),
            }),
        );
        expect(await ratingMismatches(t.db)).toEqual([]);
        const rebuilt = await rebuiltRatings(t.db);
        expect(rebuilt.find((r) => r.playerId === a)?.rating).toBe(1352);
        expect(rebuilt.find((r) => r.playerId === b)).toMatchObject({
            rating: 1250,
            deviation: 120,
        });
        const facts = await modeFacts(t.db, a);
        expect(facts[0]).toMatchObject({ games: 6, lastChange: 4.5 });
    });

    it("finds a drifted row and puts it right", async () => {
        const a = await addPlayer(t.db, "drift_a");
        const b = await addPlayer(t.db, "drift_b");
        await t.db.transaction(matchWrite(duel(a, b, now - DAY, 1600, 1600)));
        await t.db.query({
            text: "update ratings set rating = 1700 where player_id = $1",
            values: [a],
        });
        await t.db.query({
            text: `insert into ratings (player_id, mode, rating, deviation, volatility, played_at)
                values ($1, 'recall', 1200, 350, 0.06, now())`,
            values: [b],
        });
        const found = await ratingMismatches(t.db);
        expect(found).toHaveLength(2);
        expect(found.find((m) => m.playerId === a)).toMatchObject({
            stored: { rating: 1700 },
            rebuilt: { rating: 1609.5 },
        });
        expect(found.find((m) => m.playerId === b)).toMatchObject({
            mode: "recall",
            rebuilt: null,
        });
        await t.db.transaction(rebuildRatings());
        expect(await ratingMismatches(t.db)).toEqual([]);
    });
});
