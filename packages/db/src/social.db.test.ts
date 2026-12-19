import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
    closePlay,
    dailyPercentile,
    openPlay,
    playFor,
    saveFive,
    schedule,
    schedulePuzzles,
    swapPuzzle,
} from "./daily.ts";
import { httpDriver } from "./driver.ts";
import { saveEvents } from "./events.ts";
import { addMatch, addPlayer, DAY, iso, testDatabase, type TestDatabase } from "./fixtures.ts";
import { acceptFriend, askFriend, block, blockedWith, friendIds, friendsOf } from "./friends.ts";
import { groupMembers, joinGroup, memberships, openGroups, settle, unsettled } from "./leagues.ts";
import { pushesSince, purgePushes, recordPush } from "./money.ts";
import { neonHttpStandIn } from "./neon-http-stand-in.ts";
import { activities, addDay, addOutage, daysFor, outages, saveDrill } from "./progress.ts";
import {
    addSanction,
    audit,
    auditsFor,
    closeReport,
    fileReport,
    holdQueue,
    openReports,
    recentSuspicion,
    saveStaff,
    staffRole,
} from "./safety.ts";

let t: TestDatabase;
const now = Date.now();

beforeAll(async () => {
    t = await testDatabase(1);
});
afterAll(() => t.drop());

describe("friends and blocks", () => {
    it("ask, accept by asking back, and end on a block", async () => {
        const a = await addPlayer(t.db, "fr_a");
        const b = await addPlayer(t.db, "fr_b");
        const c = await addPlayer(t.db, "fr_c");
        await t.db.transaction(askFriend(a, b, iso(now)));
        expect((await friendsOf(t.db, a))[0]).toMatchObject({ playerId: b, state: "asked" });
        expect((await friendsOf(t.db, b))[0]).toMatchObject({ playerId: a, state: "asking" });
        await t.db.transaction(askFriend(b, a, iso(now)));
        expect(await friendIds(t.db, a)).toEqual([b]);
        await t.db.transaction(askFriend(c, a, iso(now)));
        await t.db.query(acceptFriend(a, c, iso(now)));
        expect((await friendIds(t.db, a)).sort()).toEqual([b, c].sort());
        await t.db.transaction(block(b, a, iso(now)));
        expect(await friendIds(t.db, a)).toEqual([c]);
        expect(await blockedWith(t.db, a)).toEqual([b]);
        await expect(t.db.transaction(askFriend(a, b, iso(now)))).rejects.toThrow(/blocked/);
    });
});

describe("the daily", () => {
    it("schedules puzzles, keeps one attempt and ranks solvers", async () => {
        await t.db.query(
            schedulePuzzles([
                { day: "2026-12-20", tiles: [2, 3, 5, 7, 25, 100], target: 135, generator: 1 },
                { day: "2026-12-21", tiles: [1, 4, 6, 8, 50, 75], target: 312, generator: 1 },
            ]),
        );
        expect((await schedule(t.db, "2026-12-20", 60)).map((p) => p.day)).toEqual([
            "2026-12-20",
            "2026-12-21",
        ]);
        const solve = async (
            username: string,
            minutes: number,
            steps: { a: number; op: string; b: number }[],
        ) => {
            const p = await addPlayer(t.db, username);
            const opened = Date.UTC(2026, 11, 20, 9);
            await t.db.query(openPlay(p, "2026-12-20", iso(opened)));
            await t.db.query(openPlay(p, "2026-12-20", iso(opened + 60_000)));
            await t.db.query(
                closePlay({
                    playerId: p,
                    day: "2026-12-20",
                    path: steps,
                    at: iso(opened + minutes * 60_000),
                }),
            );
            return p;
        };
        const fast = await solve("daily_fast", 1, [
            { a: 5, op: "×", b: 25 },
            { a: 125, op: "+", b: 10 },
        ]);
        const slow = await solve("daily_slow", 3, [
            { a: 5, op: "×", b: 25 },
            { a: 125, op: "+", b: 10 },
        ]);
        expect(await dailyPercentile(t.db, "2026-12-20", fast)).toBe(100);
        expect(await dailyPercentile(t.db, "2026-12-20", slow)).toBe(0);
        await solve("daily_tie", 3, [
            { a: 5, op: "×", b: 25 },
            { a: 125, op: "+", b: 10 },
        ]);
        const long = await solve("daily_long", 1, [
            { a: 5, op: "×", b: 25 },
            { a: 7, op: "+", b: 3 },
            { a: 125, op: "+", b: 10 },
        ]);
        const missed = await solve("daily_miss", 2, [{ a: 100, op: "+", b: 25 }]);
        expect(await dailyPercentile(t.db, "2026-12-20", fast)).toBe(100);
        expect(await dailyPercentile(t.db, "2026-12-20", slow)).toBe(50);
        expect(await dailyPercentile(t.db, "2026-12-20", long)).toBe(25);
        expect(await dailyPercentile(t.db, "2026-12-20", missed)).toBeNull();
        await t.db.query(saveFive(fast, "2026-12-20", [900, null, 1200, 800, 3000]));
        const play = await playFor(t.db, fast, "2026-12-20");
        expect(play).toMatchObject({
            openedAt: "2026-12-20T09:00:00.000Z",
            five: [900, null, 1200, 800, 3000],
        });
        await expect(
            t.db.transaction(
                swapPuzzle({ day: "2026-12-20", tiles: [1, 2], target: 3, generator: 1 }),
            ),
        ).rejects.toThrow(/already played/);
    });
});

describe("progress facts", () => {
    it("list streak days, outages and every XP activity in time order", async () => {
        const p = await addPlayer(t.db, "xp_p");
        const o = await addPlayer(t.db, "xp_o");
        await t.db.query(addDay(p, "2026-12-01"));
        await t.db.query(addDay(p, "2026-12-01"));
        await t.db.query(addDay(p, "2026-12-02"));
        expect(await daysFor(t.db, p)).toEqual(["2026-12-01", "2026-12-02"]);
        await t.db.query(addOutage("2026-12-03T10:00:00Z", "2026-12-03T12:00:00Z"));
        expect(await outages(t.db)).toHaveLength(1);
        await addMatch(t.db, {
            at: now - 3 * DAY,
            sides: [
                { playerId: p, result: 1, rating: 1200, after: 1210 },
                { playerId: o, result: 0 },
            ],
        });
        await addMatch(t.db, {
            at: now - 2 * DAY,
            rated: false,
            kind: "room",
            sides: [{ playerId: p }, { playerId: o }],
        });
        await addMatch(t.db, { at: now - DAY, ending: "abort", sides: [{ playerId: p }] });
        await t.db.query(
            saveDrill({
                id: randomUUID(),
                playerId: p,
                mode: "sprint",
                template: 4,
                startedAt: iso(now - 1000),
                ms: [1, 2],
            }),
        );
        const facts = await activities(t.db, [p], null, null);
        expect(facts.map((f) => f.kind)).toEqual(["rated", "unrated", "drill"]);
        expect(facts[0]).toMatchObject({ result: 1, opponentId: o, ghost: false });
        const week = await activities(t.db, [p], iso(now - 2.5 * DAY), iso(now));
        expect(week.map((f) => f.kind)).toEqual(["unrated", "drill"]);
    });
});

describe("leagues", () => {
    it("fill groups to 30, open a new one when full, and settle once", async () => {
        const week = "2026-12-14";
        const players: string[] = [];
        for (let i = 0; i < 31; i++) players.push(await addPlayer(t.db, `league_${i}`));
        for (const p of players) {
            const [group] = await openGroups(t.db, week, 2, 4);
            await t.db.transaction(
                joinGroup({
                    playerId: p,
                    groupId: group?.id ?? null,
                    newGroupId: randomUUID(),
                    week,
                    tier: 2,
                    band: 4,
                    at: iso(now),
                }),
            );
        }
        const [first] = await memberships(t.db, players[0] as string);
        const [last] = await memberships(t.db, players[30] as string);
        expect(first?.leagueId).not.toBe(last?.leagueId);
        expect(await groupMembers(t.db, first?.leagueId as string)).toHaveLength(30);
        expect(await openGroups(t.db, week, 2, 4)).toHaveLength(1);
        expect(await unsettled(t.db, week, 4)).toHaveLength(2);
        await t.db.query(
            settle(
                first?.leagueId as string,
                players
                    .slice(0, 30)
                    .map((playerId, i) => ({ playerId, move: i < 7 ? 1 : i >= 25 ? -1 : 0 })),
            ),
        );
        await t.db.query(
            settle(
                first?.leagueId as string,
                players.slice(0, 30).map((playerId) => ({ playerId, move: -1 })),
            ),
        );
        expect((await memberships(t.db, players[0] as string))[0]?.move).toBe(1);
        expect(await unsettled(t.db, week, 4)).toEqual([last?.leagueId]);
    });
});

describe("safety, staff and pushes", () => {
    it("queue reports and holds, audit staff actions, and cap pushes", async () => {
        const reporter = await addPlayer(t.db, "rep_by");
        const subject = await addPlayer(t.db, "rep_of");
        await t.db.query(
            fileReport({
                reporterId: reporter,
                subjectId: subject,
                matchId: null,
                reason: "cheating",
                note: null,
                at: iso(now),
            }),
        );
        const [report] = await openReports(t.db);
        expect(report).toMatchObject({ subject: "rep_of", reason: "cheating" });
        await t.db.transaction([
            closeReport(report?.id as string, "moderator@rally.test", "warned", iso(now)),
            audit({
                staff: "moderator@rally.test",
                action: "report.close",
                target: subject,
                reason: "Warned",
                at: iso(now),
            }),
        ]);
        expect(await openReports(t.db)).toEqual([]);
        expect((await auditsFor(t.db, subject))[0]).toMatchObject({ action: "report.close" });
        await t.db.query(
            addSanction({
                playerId: subject,
                type: "hold",
                startsAt: iso(now - 1000),
                endsAt: null,
                reason: "Suspicion over threshold",
                staff: null,
            }),
        );
        expect((await holdQueue(t.db))[0]).toMatchObject({ playerId: subject, staff: null });
        await addMatch(t.db, {
            at: now - DAY,
            sides: [
                { playerId: reporter, result: 1, suspicion: 0.4 },
                { playerId: subject, result: 0, suspicion: 0.9 },
            ],
        });
        const suspicion = await recentSuspicion(t.db, iso(now - 7 * DAY));
        expect(suspicion).toEqual([{ playerId: reporter, scores: [0.4] }]);
        await t.db.query(saveStaff("Admin@Rally.test", "admin"));
        expect(await staffRole(t.db, "admin@rally.test")).toBe("admin");
        await t.db.query(recordPush(reporter, "streak", iso(now - 40 * DAY)));
        await t.db.query(recordPush(reporter, "challenge", iso(now - 1000)));
        expect(await pushesSince(t.db, reporter, iso(now - DAY))).toBe(1);
        await t.db.query(purgePushes(iso(now)));
        expect(await pushesSince(t.db, reporter, iso(now - 100 * DAY))).toBe(1);
    });
});

describe("the HTTP driver", () => {
    it("reads the same shapes as pg through the Neon stand-in", async () => {
        const http = httpDriver(t.url, { fetch: neonHttpStandIn(t.url) });
        const p = await addPlayer(t.db, "http_p");
        await http.query(
            saveEvents([{ playerId: p, name: "app_opened", props: { cold: true }, at: iso(now) }]),
        );
        await http.query(addDay(p, "2026-12-05"));
        expect(await daysFor(http, p)).toEqual(["2026-12-05"]);
        await addMatch(t.db, {
            at: now - DAY,
            sides: [{ playerId: p, result: 1, rating: 1200, after: 1210 }],
        });
        const facts = await activities(http, [p], null, null);
        expect(facts[0]).toMatchObject({ kind: "rated", result: 1 });
    });
});
