import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { saveStoreEvent } from "./events.ts";
import { addMatch, addPlayer, DAY, iso, testDatabase, type TestDatabase } from "./fixtures.ts";
import { grantPro, proFor, savePurchase } from "./money.ts";
import { colos, findPlayers, ratedShare } from "./ops.ts";
import { nextUsernameChange, rename } from "./players.ts";
import { setRating } from "./ratings.ts";
import {
    addSanction,
    appealNote,
    appealsBy,
    assign,
    audit,
    closeCheatingReports,
    closeReport,
    decidedBy,
    endSanctions,
    fileReport,
    holdCases,
    holdUnlessHeld,
    liveConfig,
    noticesFor,
    recentSuspicion,
    refundableSeats,
    reportQueue,
    reportsSince,
    standings,
} from "./safety.ts";

let t: TestDatabase;
const now = Date.now();

beforeAll(async () => {
    t = await testDatabase(1);
});
afterAll(() => t.drop());

function report(
    reporterId: string,
    subjectId: string,
    reason: "cheating" | "username",
    at: number,
) {
    return fileReport({ reporterId, subjectId, matchId: null, reason, note: null, at: iso(at) });
}

describe("the report queue", () => {
    it("puts reporters with upheld reports first and leaves held players' cheating reports to the case", async () => {
        const trusted = await addPlayer(t.db, "q_trusted");
        const fresh = await addPlayer(t.db, "q_fresh");
        const subject = await addPlayer(t.db, "q_subject");
        const other = await addPlayer(t.db, "q_other");
        const old = randomUUID();
        await t.db.transaction([
            fileReport({
                id: old,
                reporterId: trusted,
                subjectId: other,
                matchId: null,
                reason: "username",
                note: null,
                at: iso(now - 5 * DAY),
            }),
            closeReport(old, "mod@rally.test", "upheld", iso(now - 4 * DAY)),
            report(fresh, subject, "username", now - 3000),
            report(trusted, subject, "username", now - 1000),
        ]);
        const open = (await reportQueue(t.db, { status: "open" })).filter(
            (r) => r.subjectId === subject,
        );
        expect(open.map((r) => r.reporterId)).toEqual([trusted, fresh]);
        expect(open[0]?.upheld).toBe(1);
        expect(await reportsSince(t.db, trusted, iso(now - DAY))).toBe(1);

        await t.db.query(report(fresh, other, "cheating", now));
        const cheating = async () =>
            (await reportQueue(t.db, { status: "open" })).filter(
                (r) => r.subjectId === other && r.reason === "cheating",
            );
        expect(await cheating()).toHaveLength(1);
        await t.db.query(holdUnlessHeld(other, "Cheating reports", iso(now - 500)));
        await t.db.query(holdUnlessHeld(other, "Cheating reports", iso(now - 400)));
        expect(await cheating()).toEqual([]);
        const holds = await holdCases(t.db, { since: iso(now - 30 * DAY), noise: 0.2 });
        expect(holds.filter((h) => h.playerId === other)).toHaveLength(1);

        await t.db.query(closeCheatingReports(other, "rev@rally.test", "upheld", iso(now)));
        expect((await reportQueue(t.db, { status: "closed" }))[0]).toMatchObject({
            subjectId: other,
            outcome: "upheld",
            staff: "rev@rally.test",
        });
    });

    it("assigns with the newest audit entry and lists a staff member's own", async () => {
        const a = await addPlayer(t.db, "as_a");
        const b = await addPlayer(t.db, "as_b");
        const id = randomUUID();
        await t.db.query(
            fileReport({
                id,
                reporterId: a,
                subjectId: b,
                matchId: null,
                reason: "username",
                note: null,
                at: iso(now),
            }),
        );
        await t.db.query(
            assign({ staff: "m@rally.test", target: id, to: "m@rally.test", at: iso(now) }),
        );
        expect(
            (await reportQueue(t.db, { status: "mine", staff: "m@rally.test" })).map((r) => r.id),
        ).toContain(id);
        await t.db.query(
            assign({ staff: "m@rally.test", target: id, to: null, at: iso(now + 1000) }),
        );
        expect(
            (await reportQueue(t.db, { status: "mine", staff: "m@rally.test" })).map((r) => r.id),
        ).not.toContain(id);
    });
});

describe("holds", () => {
    it("don't count suspicion from before a cleared hold again", async () => {
        const player = await addPlayer(t.db, "h_cleared");
        const opponent = await addPlayer(t.db, "h_opp");
        await addMatch(t.db, {
            at: now - 3 * DAY,
            sides: [
                { playerId: player, result: 1, suspicion: 0.9 },
                { playerId: opponent, result: 0 },
            ],
        });
        const mine = async () =>
            (await recentSuspicion(t.db, iso(now - 30 * DAY))).find((p) => p.playerId === player);
        expect((await mine())?.scores).toEqual([0.9]);
        await t.db.query(
            addSanction({
                playerId: player,
                type: "hold",
                startsAt: iso(now - 2 * DAY),
                endsAt: null,
                reason: "x",
                staff: null,
            }),
        );
        expect(await mine()).toBeUndefined();
        await t.db.query(endSanctions(player, "hold", iso(now - DAY)));
        expect((await standings(t.db, [player])).get(player)?.held).toBe(false);
        expect(await mine()).toBeUndefined();
    });
});

describe("notices and appeals", () => {
    it("list a person's decisions but never holds, and find each appeal and who decided", async () => {
        const player = await addPlayer(t.db, "n_player");
        const warn = randomUUID();
        await t.db.transaction([
            addSanction({
                playerId: player,
                type: "hold",
                startsAt: iso(now - 9000),
                endsAt: null,
                reason: "x",
                staff: null,
            }),
            addSanction({
                id: warn,
                playerId: player,
                type: "warn",
                startsAt: iso(now - 8000),
                endsAt: iso(now - 8000),
                reason: "Solver use",
                staff: "rev@rally.test",
            }),
            ...setRating({
                staff: "dev@rally.localhost",
                action: "rating.reset",
                playerId: player,
                mode: "sprint",
                rating: 1500,
                deviation: 60,
                volatility: 0.06,
                reason: "Development player",
                at: iso(now - 7000),
            }),
            ...setRating({
                staff: "rev@rally.test",
                action: "rating.reset",
                playerId: player,
                mode: "reach",
                rating: 1200,
                deviation: 350,
                volatility: 0.06,
                reason: "Solver use",
                at: iso(now - 6000),
                data: { notice: true },
            }),
        ]);
        const notices = await noticesFor(t.db, player);
        expect(notices.map((n) => n.source)).toEqual(["rating.reset", "warn"]);
        expect(notices[0]).toMatchObject({ mode: "reach", staff: "rev@rally.test" });
        await t.db.query(
            fileReport({
                reporterId: player,
                subjectId: player,
                matchId: null,
                reason: "other",
                note: appealNote(warn, "I practise every day."),
                at: iso(now),
            }),
        );
        expect((await appealsBy(t.db, player))[0]?.appeal).toBe(warn);
        expect(await reportsSince(t.db, player, iso(now - DAY))).toBe(0);
        expect(await decidedBy(t.db, warn)).toBe("rev@rally.test");
    });
});

describe("refunds", () => {
    it("find the points opponents lost to a player, once", async () => {
        const cheater = await addPlayer(t.db, "r_cheat");
        const victim = await addPlayer(t.db, "r_victim");
        const winner = await addPlayer(t.db, "r_winner");
        const lost = await addMatch(t.db, {
            at: now - DAY,
            sides: [
                { playerId: cheater, result: 1, rating: 1500, after: 1512 },
                { playerId: victim, result: 0, rating: 1480, after: 1468 },
            ],
        });
        await addMatch(t.db, {
            at: now - DAY + 60_000,
            sides: [
                { playerId: cheater, result: 0, rating: 1512, after: 1500 },
                { playerId: winner, result: 1, rating: 1400, after: 1415 },
            ],
        });
        const seats = await refundableSeats(t.db, cheater, iso(now - 2 * DAY));
        expect(seats).toEqual([{ matchId: lost, playerId: victim, mode: "sprint", lost: 12 }]);
        await t.db.transaction(
            setRating({
                staff: "rev@rally.test",
                action: "rating.refund",
                playerId: victim,
                mode: "sprint",
                rating: 1480,
                deviation: 58,
                volatility: 0.06,
                reason: "Opponent confirmed cheating",
                at: iso(now),
                data: { notice: true, cheater, points: 12, matches: [lost] },
            }),
        );
        expect(await refundableSeats(t.db, cheater, iso(now - 2 * DAY))).toEqual([]);
        expect((await noticesFor(t.db, victim))[0]).toMatchObject({
            source: "rating.refund",
            points: 12,
        });
    });
});

describe("renames", () => {
    it("don't hold back the player's own next change after a forced rename", async () => {
        const player = await addPlayer(t.db, "rude_name");
        const at = iso(now);
        await t.db.transaction([
            ...rename(player, "player_48213", at),
            addSanction({
                playerId: player,
                type: "rename",
                startsAt: at,
                endsAt: at,
                reason: "Offensive",
                staff: "m@rally.test",
            }),
        ]);
        expect(await nextUsernameChange(t.db, player, iso(now + 1000))).toBeNull();
        await t.db.transaction(rename(player, "kind_name", iso(now + 2000)));
        expect(await nextUsernameChange(t.db, player, iso(now + 3000))).not.toBeNull();
    });
});

describe("money and config", () => {
    it("grants Pro as a purchase, ends it on a refund and keeps store events once", async () => {
        const player = await addPlayer(t.db, "m_grant");
        await t.db.query(
            grantPro({
                id: randomUUID(),
                playerId: player,
                at: iso(now - 1000),
                expiresAt: iso(now + 30 * DAY),
            }),
        );
        expect(await proFor(t.db, player)).toMatchObject({
            pro: true,
            status: "active",
            product: "rally_pro_grant",
        });
        const refund = {
            id: "evt_refund_1",
            playerId: player,
            type: "refund",
            product: "rally_pro_yearly",
            store: "APP_STORE",
            expiresAt: iso(now - 100),
            at: iso(now - 100),
        };
        const event = { playerId: player, name: "refund", props: {}, at: iso(now - 100) };
        for (let i = 0; i < 2; i++) {
            await t.db.transaction([saveStoreEvent(refund.id, event), savePurchase(refund)]);
        }
        expect(await proFor(t.db, player)).toMatchObject({ pro: false, status: "ended" });
        const { rows } = await t.db.query({
            text: "select count(*)::integer as n from events where player_id = $1 and name = 'refund'",
            values: [player],
        });
        expect(rows[0]?.n).toBe(1);
    });

    it("serves each flag's newest setting", async () => {
        const at = (ms: number) => iso(now + ms);
        await t.db.transaction([
            audit({
                staff: "a@rally.test",
                action: "config.flag",
                target: "config",
                reason: "Try share cards",
                data: { name: "share_cards", on: true },
                at: at(0),
            }),
            audit({
                staff: "a@rally.test",
                action: "config.flag",
                target: "config",
                reason: "Off again",
                data: { name: "share_cards", on: false },
                at: at(1000),
            }),
            audit({
                staff: "a@rally.test",
                action: "config.flag",
                target: "config",
                reason: "Rooms of 8",
                data: { name: "big_rooms", on: true },
                at: at(500),
            }),
        ]);
        expect((await liveConfig(t.db)).flags).toEqual([
            { name: "big_rooms", on: true, reason: "Rooms of 8" },
            { name: "share_cards", on: false, reason: "Off again" },
        ]);
    });
});

describe("operations", () => {
    it("count rated ghost games, recent locations and find players by name or id", async () => {
        const a = await addPlayer(t.db, "ops_alpha");
        const b = await addPlayer(t.db, "ops_beta");
        await addMatch(t.db, {
            at: now - 60_000,
            sides: [
                { playerId: a, result: 1 },
                { playerId: b, result: 0 },
            ],
        });
        await addMatch(t.db, {
            at: now - 30_000,
            kind: "ghost",
            sides: [
                { playerId: a, result: 1 },
                { playerId: null, result: 0 },
            ],
        });
        const share = await ratedShare(t.db, iso(now - 120_000));
        expect(share.find((s) => s.mode === "sprint")).toMatchObject({ games: 2, ghost: 1 });
        expect((await colos(t.db, iso(now - 120_000)))[0]).toEqual({ colo: "LHR", count: 2 });
        expect((await findPlayers(t.db, "ops_")).map((p) => p.username)).toEqual([
            "ops_alpha",
            "ops_beta",
        ]);
        expect((await findPlayers(t.db, "", [b])).map((p) => p.id)).toEqual([b]);
        expect(await findPlayers(t.db, "%")).toEqual([]);
    });
});
