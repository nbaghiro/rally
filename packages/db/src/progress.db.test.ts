import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { closePlay, friendsPlays, openPlay, schedulePuzzles } from "./daily.ts";
import { addMatch, addPlayer, DAY, iso, testDatabase, type TestDatabase } from "./fixtures.ts";
import { acceptFriend, askFriend, block, blocksOf, friendCount, friendship } from "./friends.ts";
import { dueGroups, groupsOf, joinGroup, settle } from "./leagues.ts";
import { roomBoard } from "./matches.ts";
import { pushLog, recordPush } from "./money.ts";
import { clearPushToken, devicesFor, saveDevice } from "./players.ts";
import { addDay, daysForMany } from "./progress.ts";
import { remindersAt } from "./reminders.ts";

let t: TestDatabase;
const now = Date.now();

beforeAll(async () => {
    t = await testDatabase(1);
});
afterAll(() => t.drop());

describe("friends", () => {
    it("reads the pair's state from either side, counts friends and lists blocks", async () => {
        const a = await addPlayer(t.db, "pr_a");
        const b = await addPlayer(t.db, "pr_b");
        const c = await addPlayer(t.db, "pr_c");
        await t.db.transaction(askFriend(a, b, iso(now)));
        expect(await friendship(t.db, a, b)).toBe("asked");
        expect(await friendship(t.db, b, a)).toBe("asking");
        expect(await friendCount(t.db, a)).toBe(0);
        await t.db.query(acceptFriend(b, a, iso(now)));
        expect(await friendship(t.db, b, a)).toBe("friends");
        expect(await friendCount(t.db, b)).toBe(1);
        await t.db.transaction(block(a, c, iso(now)));
        expect(await blocksOf(t.db, a)).toEqual([
            { playerId: c, username: "pr_c", at: expect.any(String) },
        ]);
        expect(await friendship(t.db, a, c)).toBe("none");
    });

    it("lists friends' finished dailies only", async () => {
        const a = await addPlayer(t.db, "pd_a");
        const b = await addPlayer(t.db, "pd_b");
        const stranger = await addPlayer(t.db, "pd_c");
        await t.db.transaction(askFriend(a, b, iso(now)));
        await t.db.query(acceptFriend(b, a, iso(now)));
        const day = "2026-12-18";
        await t.db.query(
            schedulePuzzles([{ day, tiles: [75, 6, 25, 8, 3], target: 467, generator: 1 }]),
        );
        for (const id of [b, stranger]) {
            await t.db.query(openPlay(id, day, iso(now - 60_000)));
            await t.db.query(
                closePlay({ playerId: id, day, path: [{ a: 75, op: "×", b: 6 }], at: iso(now) }),
            );
        }
        const plays = await friendsPlays(t.db, a, day);
        expect(plays.map((p) => p.playerId)).toEqual([b]);
        expect(plays[0]?.username).toBe("pd_b");
    });
});

describe("streak days and pushes", () => {
    it("reads many players' days in one query", async () => {
        const a = await addPlayer(t.db, "dm_a");
        const b = await addPlayer(t.db, "dm_b");
        await t.db.query(addDay(a, "2026-12-01"));
        await t.db.query(addDay(a, "2026-12-02"));
        const days = await daysForMany(t.db, [a, b]);
        expect(days.get(a)).toEqual(["2026-12-01", "2026-12-02"]);
        expect(days.get(b)).toEqual([]);
    });

    it("logs pushes by category and forgets a dead token", async () => {
        const a = await addPlayer(t.db, "pl_a");
        await t.db.query(recordPush(a, "streak", iso(now - 2 * DAY)));
        await t.db.query(recordPush(a, "daily", iso(now)));
        expect((await pushLog(t.db, a, iso(now - DAY))).map((p) => p.category)).toEqual(["daily"]);
        const device = randomUUID();
        await t.db.query(
            saveDevice({
                id: device,
                playerId: a,
                platform: "ios",
                pushToken: "ExponentPushToken[x]",
                version: "1.0.0",
                integrity: null,
            }),
        );
        await t.db.query(clearPushToken(device));
        expect((await devicesFor(t.db, a))[0]?.pushToken).toBeNull();
    });

    it("finds players whose reminder hour is now where they live", async () => {
        const at = Date.parse("2026-12-18T19:20:00Z");
        const settings = {
            notifications: { streak: true, streakAt: "19:00", daily: true, dailyAt: "08:00" },
        };
        const due = await addPlayer(t.db, "rm_a", { settings });
        const later = await addPlayer(t.db, "rm_b", {
            settings: { notifications: { streak: true, streakAt: "21:00" } },
        });
        const silent = await addPlayer(t.db, "rm_c", { settings });
        for (const [id, token] of [
            [due, "t1"],
            [later, "t2"],
        ] as const) {
            await t.db.query(
                saveDevice({
                    id: randomUUID(),
                    playerId: id,
                    platform: "android",
                    pushToken: token,
                    version: "1.0.0",
                    integrity: null,
                }),
            );
        }
        await t.db.query(addDay(due, "2026-12-18"));
        const found = await remindersAt(t.db, iso(at));
        const ids = found.map((r) => r.playerId);
        expect(ids).toContain(due);
        expect(ids).not.toContain(later);
        expect(ids).not.toContain(silent);
        expect(found.find((r) => r.playerId === due)).toMatchObject({
            today: "2026-12-18",
            streak: true,
            daily: false,
            playedToday: true,
            dailyOpened: false,
        });
    });
});

describe("league groups to settle", () => {
    it("lists unsettled groups up to a week and every group of a band", async () => {
        const a = await addPlayer(t.db, "lg_a");
        const group = randomUUID();
        await t.db.transaction(
            joinGroup({
                playerId: a,
                groupId: null,
                newGroupId: group,
                week: "2026-11-30",
                tier: 1,
                band: 7,
                at: iso(now),
            }),
        );
        expect((await dueGroups(t.db, "2026-11-30")).map((g) => g.id)).toContain(group);
        expect((await dueGroups(t.db, "2026-11-23")).map((g) => g.id)).not.toContain(group);
        expect(await groupsOf(t.db, "2026-11-30", 7)).toEqual([
            { id: group, week: "2026-11-30", tier: 1, band: 7 },
        ]);
        await t.db.query(settle(group, [{ playerId: a, move: 1 }]));
        expect((await dueGroups(t.db, "2026-11-30")).map((g) => g.id)).not.toContain(group);
    });
});

describe("room leaderboard", () => {
    it("counts wins by result for two and by top score for more, since the room opened", async () => {
        const [a, b, c] = [
            await addPlayer(t.db, "rb_a"),
            await addPlayer(t.db, "rb_b"),
            await addPlayer(t.db, "rb_c"),
        ];
        const room = "KQ7M2P";
        await addMatch(t.db, {
            at: now - 3 * DAY,
            kind: "room",
            room,
            sides: [
                { playerId: a, result: 1, times: [900] },
                { playerId: b, result: 0, times: [] },
            ],
        });
        await addMatch(t.db, {
            at: now - 60_000,
            kind: "room",
            room,
            sides: [
                { playerId: a, result: 0, times: [900] },
                { playerId: b, result: 1, times: [800, 900] },
            ],
        });
        await addMatch(t.db, {
            at: now,
            kind: "room",
            room,
            sides: [
                { playerId: a, times: [900, 900, 900] },
                { playerId: b, times: [900] },
                { playerId: c, times: [900, null] },
            ],
        });
        const board = await roomBoard(t.db, room, iso(now - DAY));
        expect(board).toEqual([
            { playerId: a, username: "rb_a", played: 2, wins: 1, points: 4 },
            { playerId: b, username: "rb_b", played: 2, wins: 1, points: 3 },
            { playerId: c, username: "rb_c", played: 1, wins: 0, points: 1 },
        ]);
    });
});
