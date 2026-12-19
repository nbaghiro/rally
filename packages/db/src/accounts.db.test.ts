import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
    cancelDeletion,
    deletePlayers,
    dueDeletions,
    mergeGuest,
    requestDeletion,
} from "./accounts.ts";
import { saveEvents } from "./events.ts";
import {
    addMatch,
    addPlayer,
    addRatedGames,
    DAY,
    iso,
    testDatabase,
    type TestDatabase,
} from "./fixtures.ts";
import { history, matchRecord } from "./matches.ts";
import { createGuest, playerById, signUp } from "./players.ts";
import { ratingMismatches, ratingsFor } from "./ratings.ts";
import { saveDrill } from "./progress.ts";
import { randomUUID } from "node:crypto";

let t: TestDatabase;
const now = Date.now();

beforeAll(async () => {
    t = await testDatabase();
});
afterAll(() => t.drop());

async function guestWithDuel(): Promise<{ guest: string; match: string }> {
    const guest = randomUUID();
    await t.db.query(createGuest({ id: guest, timezone: "Asia/Kolkata" }));
    const recorder = await addPlayer(t.db, `rec_${guest.slice(0, 6)}`);
    const recorded = await addMatch(t.db, {
        at: now - 3 * DAY,
        sides: [{ playerId: recorder, result: 1, rating: 1080, after: 1085, times: [900] }],
    });
    const match = await addMatch(t.db, {
        at: now - 3_600_000,
        kind: "ghost",
        rated: false,
        sides: [
            { playerId: guest, result: 1, times: [1100, 1200] },
            { playerId: null, ghost: { matchId: recorded, seat: 0 }, times: [900] },
        ],
    });
    await t.db.query(
        saveDrill({
            id: randomUUID(),
            playerId: guest,
            mode: "sprint",
            template: 2,
            startedAt: iso(now - 7_200_000),
            ms: [1000, null, 1500],
        }),
    );
    await t.db.query(
        saveEvents([{ playerId: guest, name: "first_duel_finished", props: {}, at: iso(now) }]),
    );
    return { guest, match };
}

describe("merging a guest into an account", () => {
    it("makes the first duel the new account's first rated Sprint game", async () => {
        const { guest, match } = await guestWithDuel();
        const account = randomUUID();
        await t.db.transaction([
            signUp({
                id: account,
                username: "saved_guest",
                born: "2001-04-01",
                country: "IN",
                timezone: "Asia/Kolkata",
                at: iso(now),
            }),
            ...mergeGuest(guest, account, {
                matchId: match,
                seat: 0,
                rating: 1200,
                deviation: 350,
                ratingAfter: 1290,
                deviationAfter: 290,
                volatilityAfter: 0.06,
                endedAt: iso(now - 3_600_000),
            }),
        ]);
        expect(await playerById(t.db, guest)).toBeNull();
        const page = await history(t.db, account, { limit: 5 });
        expect(page).toHaveLength(1);
        expect(page[0]).toMatchObject({
            matchId: match,
            rated: true,
            rating: 1200,
            ratingAfter: 1290,
        });
        expect(page[0]?.opponent?.ghost).toBe(true);
        const [rating] = await ratingsFor(t.db, [account], "sprint");
        expect(rating).toMatchObject({ rating: 1290, deviation: 290 });
        const { rows } = await t.db.query({
            text: `select (select count(*) from drills where player_id = $1)::integer as drills,
                (select count(*) from events where player_id = $1)::integer as events`,
            values: [account],
        });
        expect(rows[0]).toEqual({ drills: 1, events: 1 });
        expect(await ratingMismatches(t.db)).toEqual([]);
    });

    it("leaves an existing account's rating alone and keeps its own daily over the guest's", async () => {
        const { guest, match } = await guestWithDuel();
        const account = await addPlayer(t.db, "existing_acct");
        await addRatedGames(t.db, account, { count: 3, rating: 1500 });
        await t.db.query({
            text: `insert into puzzles (day, tiles, target, generator) values ('2026-01-05', '{1,2}', 3, 1)`,
        });
        for (const [id, closed] of [
            [guest, "2026-01-05T10:00:00Z"],
            [account, "2026-01-05T09:00:00Z"],
        ] as const) {
            await t.db.query({
                text: `insert into plays (player_id, day, opened_at, closed_at)
                    values ($1, '2026-01-05', '2026-01-05T08:00:00Z', $2)`,
                values: [id, closed],
            });
        }
        await t.db.transaction(
            mergeGuest(guest, account, {
                matchId: match,
                seat: 0,
                rating: 1200,
                deviation: 350,
                ratingAfter: 1290,
                deviationAfter: 290,
                volatilityAfter: 0.06,
                endedAt: iso(now - 3_600_000),
            }),
        );
        const [rating] = await ratingsFor(t.db, [account], "sprint");
        expect(rating?.rating).toBe(1500);
        const record = await matchRecord(t.db, match);
        expect(record?.rated).toBe(false);
        expect(record?.seats[0]).toMatchObject({ playerId: account, ratingAfter: null });
        const { rows } = await t.db.query({
            text: "select closed_at from plays where player_id = $1",
            values: [account],
        });
        expect(rows).toHaveLength(1);
        expect((rows[0]?.closed_at as Date).toISOString()).toBe("2026-01-05T09:00:00.000Z");
        expect(await ratingMismatches(t.db)).toEqual([]);
    });

    it("refuses to merge an account as if it were a guest", async () => {
        const a = await addPlayer(t.db, "not_a_guest");
        const b = await addPlayer(t.db, "target_acct");
        await expect(t.db.transaction(mergeGuest(a, b))).rejects.toThrow(/not a guest/);
        expect(await playerById(t.db, a)).not.toBeNull();
    });
});

describe("deleting an account", () => {
    it("deactivates first, can be cancelled, and is due after 30 days", async () => {
        const p = await addPlayer(t.db, "maybe_leaving");
        await t.db.query(requestDeletion(p, iso(now - 31 * DAY)));
        expect(await dueDeletions(t.db, iso(now))).toContain(p);
        await t.db.query(cancelDeletion(p));
        expect(await dueDeletions(t.db, iso(now))).not.toContain(p);
        await t.db.query(requestDeletion(p, iso(now - 5 * DAY)));
        expect(await dueDeletions(t.db, iso(now))).not.toContain(p);
    });

    it("removes the player's rows and keeps their seats for opponents as a deleted player", async () => {
        const leaving = await addPlayer(t.db, "gone_soon");
        const opponent = await addPlayer(t.db, "stays_here");
        const match = await addMatch(t.db, {
            at: now - DAY,
            sides: [
                { playerId: leaving, result: 0, rating: 1300, after: 1290, times: [1000] },
                { playerId: opponent, result: 1, rating: 1300, after: 1310, times: [900] },
            ],
        });
        await t.db.query(
            saveEvents([
                { playerId: leaving, name: "match_started", props: {}, at: iso(now - DAY) },
            ]),
        );
        await t.db.transaction(deletePlayers([leaving]));
        expect(await playerById(t.db, leaving)).toBeNull();
        const [row] = await history(t.db, opponent, { limit: 1 });
        expect(row).toMatchObject({ matchId: match, opponent: { playerId: null, username: null } });
        const { rows } = await t.db.query({
            text: `select (select count(*) from ratings where player_id = $1)::integer as ratings,
                (select count(*) from events where player_id = $1)::integer as events,
                (select count(*) from answers where match_id = $2)::integer as answers`,
            values: [leaving, match],
        });
        expect(rows[0]).toEqual({ ratings: 0, events: 0, answers: 2 });
        expect(await ratingMismatches(t.db)).toEqual([]);
    });
});
