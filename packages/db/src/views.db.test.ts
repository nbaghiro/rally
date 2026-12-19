import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { board, friendsBoard, ineligible, place } from "./boards.ts";
import { askFriend, acceptFriend } from "./friends.ts";
import {
    addMatch,
    addPlayer,
    addRatedGames,
    DAY,
    iso,
    testDatabase,
    type TestDatabase,
} from "./fixtures.ts";
import {
    floorsFor,
    ghostRun,
    paceStats,
    pickGhost,
    refreshFloors,
    refreshGhosts,
    usuals,
} from "./ghosts.ts";
import { abortTimes, headToHead, history, matchRecord, pairTimes, voidMatch } from "./matches.ts";
import { proFor, savePurchase } from "./money.ts";
import { modeFacts } from "./ratings.ts";
import { addSanction, standings } from "./safety.ts";

let t: TestDatabase;
const now = Date.now();

beforeAll(async () => {
    t = await testDatabase();
});
afterAll(() => t.drop());

describe("scores", () => {
    it("count the answers that scored, per seat", async () => {
        const a = await addPlayer(t.db, "score_a");
        const b = await addPlayer(t.db, "score_b");
        const id = await addMatch(t.db, {
            at: now - DAY,
            sides: [
                { playerId: a, result: 1, times: [900, null, 1100, 800] },
                { playerId: b, result: 0, times: [1500, 1400] },
            ],
        });
        const { rows } = await t.db.query({
            text: "select seat, score, reached, wrong from scores where match_id = $1 order by seat",
            values: [id],
        });
        expect(rows).toEqual([
            { seat: 0, score: 3, reached: 4, wrong: 3 },
            { seat: 1, score: 2, reached: 2, wrong: 0 },
        ]);
        const record = await matchRecord(t.db, id);
        expect(record?.seats.map((s) => s.score)).toEqual([3, 2]);
        expect(record?.seats[0]?.answers).toHaveLength(4);
        const page = await history(t.db, a, { limit: 5 });
        expect(page[0]).toMatchObject({
            matchId: id,
            result: 1,
            score: 3,
            opponent: { playerId: b, username: "score_b", ghost: false, score: 2 },
        });
    });
});

describe("games and peak", () => {
    it("count rated seats per mode, leave voids out and keep the peak", async () => {
        const p = await addPlayer(t.db, "games_p");
        const ids = await addRatedGames(t.db, p, { count: 4, rating: 1300, mode: "reach" });
        await t.db.query(voidMatch(ids[3] as string));
        const [reach] = await modeFacts(t.db, p);
        expect(reach).toMatchObject({ mode: "reach", games: 3, peak: 1298 });
        expect(reach?.history).toEqual([1294, 1296, 1298]);
    });
});

describe("rivals (head-to-head)", () => {
    it("count wins, losses and draws between two players, skipping voids and ghosts", async () => {
        const a = await addPlayer(t.db, "rival_a");
        const b = await addPlayer(t.db, "rival_b");
        const play = (ra: 1 | 0.5 | 0, rb: 1 | 0.5 | 0, at: number) =>
            addMatch(t.db, {
                at,
                kind: "friend",
                sides: [
                    { playerId: a, result: ra },
                    { playerId: b, result: rb },
                ],
            });
        await play(1, 0, now - 5 * DAY);
        await play(1, 0, now - 4 * DAY);
        await play(0.5, 0.5, now - 3 * DAY);
        const voided = await play(0, 1, now - 2 * DAY);
        await t.db.query(voidMatch(voided));
        expect(await headToHead(t.db, a, b)).toEqual({ won: 2, lost: 0, drew: 1 });
        expect(await headToHead(t.db, b, a)).toEqual({ won: 0, lost: 2, drew: 1 });
        const times = await pairTimes(t.db, a, b, iso(now - 4.5 * DAY));
        expect(times).toHaveLength(3);
    });
});

describe("usuals", () => {
    it("take the median of the last 50 answers per template from rated duels only", async () => {
        const p = await addPlayer(t.db, "usual_p");
        const opponent = await addPlayer(t.db, null);
        for (let i = 0; i < 30; i++) {
            await addMatch(t.db, {
                at: now - (40 - i) * 3_600_000,
                sides: [
                    {
                        playerId: p,
                        result: 1,
                        rating: 1200,
                        after: 1201,
                        // Older matches are slow; the last 25 are fast.
                        times: [i < 5 ? 5000 : 1000, i < 5 ? 5000 : 2000],
                        templates: [7, 8],
                    },
                    { playerId: opponent, result: 0 },
                ],
            });
        }
        await addMatch(t.db, {
            at: now - 3_600_000,
            rated: false,
            sides: [{ playerId: p, times: [9000], templates: [7] }],
        });
        const found = await usuals(t.db, p, "sprint");
        expect(found).toEqual([
            { mode: "sprint", template: 7, medianMs: 1000, answers: 30, accuracy: 1 },
            { mode: "sprint", template: 8, medianMs: 2000, answers: 30, accuracy: 1 },
        ]);
    });
});

describe("pro", () => {
    it("follows the latest purchase event and its expiry", async () => {
        const fresh = await addPlayer(t.db, "pro_none");
        expect(await proFor(t.db, fresh)).toMatchObject({ pro: false, trialAvailable: true });

        const p = await addPlayer(t.db, "pro_p");
        const buy = (id: string, type: string, at: number, expires: number | null) =>
            t.db.query(
                savePurchase({
                    id,
                    playerId: p,
                    type,
                    product: "rally_pro_yearly",
                    store: "app_store",
                    expiresAt: expires === null ? null : iso(expires),
                    at: iso(at),
                }),
            );
        await buy("e1", "trial", now - 3 * DAY, now + 4 * DAY);
        expect(await proFor(t.db, p)).toMatchObject({
            pro: true,
            status: "trial",
            trialAvailable: false,
        });
        await buy("e2", "cancellation", now - 2 * DAY, null);
        expect(await proFor(t.db, p)).toMatchObject({ pro: true, status: "cancelled" });
        await buy("e3", "refund", now - DAY, null);
        expect(await proFor(t.db, p)).toMatchObject({
            pro: false,
            status: "ended",
            expiresAt: null,
        });
        await buy("e3", "renewal", now, now + 300 * DAY);
        expect((await proFor(t.db, p)).status).toBe("ended");

        const lapsed = await addPlayer(t.db, "pro_lapsed");
        await t.db.query(
            savePurchase({
                id: "e9",
                playerId: lapsed,
                type: "renewal",
                product: "rally_pro_monthly",
                store: "play_store",
                expiresAt: iso(now - 1000),
                at: iso(now - 31 * DAY),
            }),
        );
        expect(await proFor(t.db, lapsed)).toMatchObject({ pro: false, status: "ended" });
    });
});

describe("holds", () => {
    it("include sanctions that have started and not ended", async () => {
        const held = await addPlayer(t.db, "hold_p");
        const cleared = await addPlayer(t.db, "hold_cleared");
        const later = await addPlayer(t.db, "hold_later");
        const add = (
            playerId: string,
            type: "hold" | "ban" | "warn",
            starts: number,
            ends: number | null,
        ) =>
            t.db.query(
                addSanction({
                    playerId,
                    type,
                    startsAt: iso(starts),
                    endsAt: ends === null ? null : iso(ends),
                    reason: "test",
                    staff: null,
                }),
            );
        await add(held, "hold", now - DAY, null);
        await add(held, "warn", now - DAY, null);
        await add(cleared, "hold", now - 3 * DAY, now - DAY);
        await add(later, "ban", now + DAY, null);
        const found = await standings(t.db, [held, cleared, later]);
        expect(found.get(held)).toEqual({ held: true, banned: false, restricted: false });
        expect(found.get(cleared)?.held).toBe(false);
        expect(found.get(later)?.banned).toBe(false);
    });
});

describe("aborts", () => {
    it("count the aborts of the last 24 hours against the player who aborted", async () => {
        const p = await addPlayer(t.db, "abort_p");
        for (const hours of [30, 20, 5, 1]) {
            await addMatch(t.db, {
                at: now - hours * 3_600_000,
                ending: "abort",
                sides: [{ playerId: p }],
            });
        }
        const { rows } = await t.db.query({
            text: "select aborts from aborts where player_id = $1",
            values: [p],
        });
        expect(rows[0]?.aborts).toBe(3);
        expect(await abortTimes(t.db, p)).toHaveLength(3);
    });
});

describe("boards", () => {
    it("rank eligible players per mode and country, and say why others are missing", async () => {
        const mode = "recall";
        const top = await addPlayer(t.db, "board_top", { country: "IN" });
        const second = await addPlayer(t.db, "board_second", { country: "GB" });
        const tied = await addPlayer(t.db, "board_tied", { country: "IN" });
        const hidden = await addPlayer(t.db, "board_hidden", {
            settings: { privacy: { leaderboards: false } },
        });
        const fresh = await addPlayer(t.db, "board_fresh");
        const old = await addPlayer(t.db, "board_old");
        const held = await addPlayer(t.db, "board_held");
        await addRatedGames(t.db, top, { count: 10, rating: 1700, mode });
        await addRatedGames(t.db, second, { count: 10, rating: 1500, mode });
        await addRatedGames(t.db, tied, { count: 10, rating: 1500, mode });
        await addRatedGames(t.db, hidden, { count: 10, rating: 1600, mode });
        await addRatedGames(t.db, fresh, { count: 9, rating: 1800, mode });
        await addRatedGames(t.db, old, { count: 10, rating: 1900, mode, until: now - 40 * DAY });
        await addRatedGames(t.db, held, { count: 10, rating: 2000, mode });
        await t.db.query(
            addSanction({
                playerId: held,
                type: "hold",
                startsAt: iso(now - DAY),
                endsAt: null,
                reason: "test",
                staff: null,
            }),
        );
        const rows = await board(t.db, { mode, limit: 10 });
        expect(rows.map((r) => [r.rank, r.username])).toEqual([
            [1, "board_top"],
            [2, "board_second"],
            [2, "board_tied"],
        ]);
        const india = await board(t.db, { mode, country: "IN", limit: 10 });
        expect(india.map((r) => [r.rank, r.username])).toEqual([
            [1, "board_top"],
            [2, "board_tied"],
        ]);
        expect(await place(t.db, { mode, playerId: second })).toMatchObject({ rank: 2, of: 3 });
        expect(await place(t.db, { mode, playerId: tied, country: true })).toMatchObject({
            rank: 2,
            of: 2,
        });
        expect(await place(t.db, { mode, playerId: hidden })).toBeNull();
        expect(await ineligible(t.db, mode, top)).toBeNull();
        expect(await ineligible(t.db, mode, fresh)).toBe("provisional");
        expect(await ineligible(t.db, mode, old)).toBe("inactive");
        expect(await ineligible(t.db, mode, hidden)).toBe("hidden");
        expect(await ineligible(t.db, mode, held)).toBe("held");

        await t.db.transaction(askFriend(top, fresh, iso(now)));
        await t.db.query(acceptFriend(fresh, top, iso(now)));
        const friends = await friendsBoard(t.db, mode, fresh);
        expect(friends.map((r) => [r.rank, r.username])).toEqual([
            [1, "board_fresh"],
            [2, "board_top"],
        ]);
    });

    it("count a player as inactive after 30 days without a rated game", async () => {
        const p = await addPlayer(t.db, "board_idle");
        await addRatedGames(t.db, p, {
            count: 10,
            rating: 1400,
            mode: "reach",
            until: now - 31 * DAY,
        });
        await t.db.query({
            text: "update ratings set played_at = now() where player_id = $1",
            values: [p],
        });
        expect(await ineligible(t.db, "reach", p)).toBe("inactive");
    });
});

describe("ghosts", () => {
    it("pool eligible runs and pick the nearest one the seeker may meet", async () => {
        const recorder = await addPlayer(t.db, "ghost_rec");
        await addRatedGames(t.db, recorder, { count: 12, rating: 1410, times: [800, 900, 1000] });
        const fewGames = await addPlayer(t.db, "ghost_few");
        await addRatedGames(t.db, fewGames, { count: 5, rating: 1405 });
        const seeker = await addPlayer(t.db, "ghost_seeker");
        const friend = await addPlayer(t.db, "ghost_friend");
        await t.db.transaction(askFriend(friend, recorder, iso(now)));
        await t.db.query(acceptFriend(recorder, friend, iso(now)));

        await t.db.query(refreshGhosts);
        const { rows } = await t.db.query({
            text: "select player_id, count(*)::integer as runs from ghosts group by player_id",
        });
        const runs = new Map(rows.map((r) => [r.player_id, r.runs]));
        expect(runs.get(recorder)).toBe(12);
        expect(runs.has(fewGames)).toBe(false);

        const ghost = await pickGhost(t.db, { mode: "sprint", rating: 1400, seekerId: seeker });
        expect(ghost).toMatchObject({ playerId: recorder, username: "ghost_rec", rating: 1400 });
        expect(
            await pickGhost(t.db, { mode: "sprint", rating: 1400, seekerId: recorder }),
        ).toBeNull();
        expect(
            await pickGhost(t.db, { mode: "sprint", rating: 1400, seekerId: friend }),
        ).toBeNull();
        expect(
            await pickGhost(t.db, { mode: "sprint", rating: 1600, seekerId: seeker }),
        ).toBeNull();

        const run = await ghostRun(t.db, ghost?.matchId as string, ghost?.seat as number);
        expect(run.map((a) => a.ms)).toEqual([800, 900, 1000]);

        // Once met, a run is never served to the same player again.
        await addMatch(t.db, {
            at: now - 1000,
            kind: "ghost",
            sides: [
                { playerId: seeker, result: 1, rating: 1400, after: 1404 },
                { playerId: null, ghost: { matchId: ghost?.matchId as string, seat: 0 } },
            ],
        });
        const next = await pickGhost(t.db, { mode: "sprint", rating: 1400, seekerId: seeker });
        expect(next?.matchId).not.toBe(ghost?.matchId);

        // A held recorder leaves the pool.
        await t.db.query(
            addSanction({
                playerId: recorder,
                type: "hold",
                startsAt: iso(now - 1000),
                endsAt: null,
                reason: "test",
                staff: null,
            }),
        );
        expect(
            await pickGhost(t.db, { mode: "sprint", rating: 1400, seekerId: seeker }),
        ).toBeNull();
        await t.db.query(refreshGhosts);
        const after = await t.db.query({
            text: "select count(*)::integer as n from ghosts where player_id = $1",
            values: [recorder],
        });
        expect(after.rows[0]?.n).toBe(0);
    });
});

describe("floors and pace", () => {
    it("take the 1st percentile of right-first-time answers by top players", async () => {
        const p = await addPlayer(t.db, "floor_p");
        const opponent = await addPlayer(t.db, null);
        for (let i = 0; i < 4; i++) {
            const times = Array.from({ length: 30 }, (_, k) => 400 + (i * 30 + k) * 10);
            await addMatch(t.db, {
                at: now - (10 - i) * 3_600_000,
                sides: [
                    {
                        playerId: p,
                        result: 1,
                        rating: 1650,
                        after: 1651,
                        times,
                        templates: times.map(() => 3),
                    },
                    { playerId: opponent, result: 0 },
                ],
            });
        }
        await t.db.query(refreshFloors);
        const floors = await floorsFor(t.db, "sprint");
        expect(floors.get(3)).toBe(410);
        const pace = await paceStats(t.db, "sprint", 1640);
        expect(pace.find((s) => s.template === 3)).toMatchObject({ answers: 120, median: 995 });
    });
});
