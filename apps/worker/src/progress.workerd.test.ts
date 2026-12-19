import { afterEach, describe, expect, it } from "vitest";

import { Daily, DailyResult } from "@rally/contract/daily";
import { Leaderboard } from "@rally/contract/leaderboard";
import { League } from "@rally/contract/league";
import { Lobby } from "@rally/contract/profile";
import { schedulePuzzles } from "@rally/db/daily";
import { matchId, matchWrite } from "@rally/db/matches";
import { addDays, utcDate } from "@rally/rules/calendar";
import { dailyPuzzle, valuesOf } from "@rally/rules/daily";
import { bandFor, weekEnds, weekOf, weekStarts } from "@rally/rules/leagues";
import { solve, treeToPath } from "@rally/rules/reach";

import {
    call,
    env,
    makePlayerWith,
    post,
    pushesTo,
    resetClock,
    serverNow,
    setClock,
    withPushToken,
    type TestPlayer,
} from "./client.workerd.ts";
import { database } from "./database.ts";

async function json<T>(response: Response, schema: { parse(v: unknown): T }): Promise<T> {
    if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
    return schema.parse(await response.json());
}

async function errorCode(response: Response): Promise<string> {
    return ((await response.json()) as { error: { code: string } }).error.code;
}

/** The shortest solution of a day's puzzle, by value, as the app sends it. */
function solutionFor(tiles: number[], target: number) {
    const found = solve(tiles).get(target);
    if (!found) throw new Error("No solution");
    return valuesOf(tiles, treeToPath(tiles, found.example));
}

/** Ten rated Sprint games for a player against a stand-in opponent, ending at `rating`. */
async function placed(player: string, opponent: string, rating: number): Promise<void> {
    const statements = [];
    for (let i = 0; i < 10; i++) {
        const ended = Date.now() - (10 - i) * 60_000;
        statements.push(
            ...matchWrite({
                id: matchId(ended),
                mode: "sprint",
                kind: "queue",
                rated: true,
                seed: 100 + i,
                generator: 1,
                settings: {},
                room: null,
                colo: "local",
                startedAt: new Date(ended - 90_000).toISOString(),
                endedAt: new Date(ended).toISOString(),
                ending: "finished",
                seats: [0, 1].map((seat) => ({
                    seat,
                    playerId: seat === 0 ? player : opponent,
                    ghost: null,
                    result: seat === 0 ? 1 : 0,
                    rating: 1200,
                    deviation: 60,
                    ratingAfter: seat === 0 ? rating : 1200,
                    deviationAfter: 60,
                    volatilityAfter: 0.06,
                    suspicion: null,
                    answers: [],
                })),
                ratings: [
                    { playerId: player, rating, deviation: 60, volatility: 0.06 },
                    { playerId: opponent, rating: 1200, deviation: 60, volatility: 0.06 },
                ],
                days: [],
            }),
        );
    }
    await database(env).transaction(statements);
}

afterEach(async () => {
    await resetClock();
});

describe("the daily", () => {
    it("opens on the server clock, scores the attempt, counts the streak and shares a grid", async () => {
        const me = await makePlayerWith({ timezone: "UTC" });
        const day = utcDate(await serverNow());
        const before = await json(
            await call("GET", `/v1/daily?day=${day}`, { jwt: me.jwt }),
            Daily,
        );
        expect(before.state).toBe("open");
        expect(before.puzzle).toBeNull();

        const opened = await json(await post("/v1/daily/open", { day }, me.jwt), Daily);
        expect(opened.state).toBe("playing");
        const puzzle = opened.puzzle as { tiles: number[]; target: number };
        expect(puzzle).toEqual({
            tiles: dailyPuzzle(1, day).tiles,
            target: dailyPuzzle(1, day).target,
        });
        const again = await json(await post("/v1/daily/open", { day }, me.jwt), Daily);
        expect(again.openedAt).toBe(opened.openedAt);

        const path = solutionFor(puzzle.tiles, puzzle.target);
        const result = await json(
            await post(
                "/v1/daily/close",
                { day, path, gaveUp: false, five: [900, 1100, null, 1000, 1200] },
                me.jwt,
            ),
            DailyResult,
        );
        expect(result.solved).toBe(true);
        expect(result.steps).toBe(path.length);
        expect(result.five).toEqual({ correct: 4, ms: 4200 });
        // Nobody else has finished yet, so there's no place to show.
        expect(result.percentile).toBeNull();

        const twice = await post(
            "/v1/daily/close",
            { day, path, gaveUp: false, five: [1, 1, 1, 1, 1] },
            me.jwt,
        );
        expect(await errorCode(twice)).toBe("daily_already_played");

        const done = await json(await call("GET", `/v1/daily?day=${day}`, { jwt: me.jwt }), Daily);
        expect(done.state).toBe("done");
        expect(done.share).toMatch(
            new RegExp(`^Rally Daily ${done.number} · ${puzzle.target} in ${path.length} step`),
        );
        expect(done.share?.split("\n")[2]).toBe("🟩🟩⬜🟩🟩");

        const rival = await makePlayerWith({ timezone: "UTC" });
        await post("/v1/daily/open", { day }, rival.jwt);
        const gaveUp = await json(
            await post(
                "/v1/daily/close",
                { day, path: [], gaveUp: true, five: [null, null, null, null, null] },
                rival.jwt,
            ),
            DailyResult,
        );
        expect(gaveUp.percentile).toBeNull();
        const ranked = await json(
            await call("GET", `/v1/daily?day=${day}`, { jwt: me.jwt }),
            Daily,
        );
        expect(ranked.result?.percentile).toBe(100);

        const lobby = await json(await call("GET", "/v1/lobby", { jwt: me.jwt }), Lobby);
        expect(lobby.daily.state).toBe("done");
        expect(lobby.streak.playedToday).toBe(true);
        expect(lobby.streak.current).toBe(1);
    });

    it("refuses impossible steps and days that aren't out yet", async () => {
        const me = await makePlayerWith({ timezone: "UTC" });
        const now = await serverNow();
        const day = utcDate(now);
        await post("/v1/daily/open", { day }, me.jwt);
        const bad = await post(
            "/v1/daily/close",
            {
                day,
                path: [{ a: 999, op: "+", b: 1 }],
                gaveUp: true,
                five: [null, null, null, null, null],
            },
            me.jwt,
        );
        expect(await errorCode(bad)).toBe("bad_request");
        const ahead = await call("GET", `/v1/daily?day=${addDays(day, 2)}`, { jwt: me.jwt });
        expect(await errorCode(ahead)).toBe("daily_not_servable");
    });

    it("keeps past days for the Pro archive", async () => {
        const me = await makePlayerWith({ timezone: "UTC" });
        const old = addDays(utcDate(await serverNow()), -3);
        const puzzle = dailyPuzzle(1, old);
        await database(env).query(
            schedulePuzzles([
                { day: old, tiles: puzzle.tiles, target: puzzle.target, generator: 1 },
            ]),
        );
        const response = await call("GET", `/v1/daily?day=${old}`, { jwt: me.jwt });
        expect(await errorCode(response)).toBe("pro_required");
    });
});

describe("drills", () => {
    it("stores each drill once and clamps its start to the last 7 days", async () => {
        const me = await makePlayerWith({});
        const drill = {
            id: crypto.randomUUID(),
            mode: "sprint",
            template: 3,
            startedAt: "2020-01-01T00:00:00Z",
            ms: [900, null, 1100],
        };
        const first = await post("/v1/drills", { drills: [drill] }, me.jwt);
        expect(await first.json()).toEqual({ stored: 1 });
        const repeat = await post("/v1/drills", { drills: [drill] }, me.jwt);
        expect(await repeat.json()).toEqual({ stored: 0 });
        const { rows } = await database(env).query({
            text: "select started_at from drills where id = $1",
            values: [drill.id],
        });
        const started = Date.parse(String((rows[0] as { started_at: Date }).started_at));
        expect(Date.now() - started).toBeLessThanOrEqual(7 * 86_400_000 + 60_000);
    });
});

describe("weekly leagues", () => {
    it("joins on the first XP of the week and settles at the band's week end", async () => {
        // Wednesday noon of this week in UTC's band, so the run never straddles a week end.
        const band = bandFor(0);
        await setClock(weekStarts(weekOf(await serverNow(), band), band) + 2.5 * 86_400_000);
        const me = await makePlayerWith({ timezone: "UTC" });
        const token = await withPushToken(me);
        const none = await json(await call("GET", "/v1/league", { jwt: me.jwt }), League);
        expect(none.state).toBe("none");
        expect(none.rows).toEqual([]);

        const drill = {
            id: crypto.randomUUID(),
            mode: "sprint",
            template: null,
            startedAt: new Date(await serverNow()).toISOString(),
            ms: [800, 900],
        };
        await post("/v1/drills", { drills: [drill] }, me.jwt);
        const open = await json(await call("GET", "/v1/league", { jwt: me.jwt }), League);
        expect(open.state).toBe("open");
        const mine = open.rows.find((r) => r.player.id === me.playerId);
        expect(mine?.points).toBe(5);

        const ends = weekEnds(open.week, open.band);
        await setClock(ends + 10 * 60_000);
        expect(weekOf(ends + 10 * 60_000, open.band)).toBe(open.week);
        const job = await post("/v1/dev/jobs/hourly", {});
        const { steps } = (await job.json()) as { steps: string[] };
        expect(steps.some((s) => s.startsWith("settled"))).toBe(true);

        const { rows } = await database(env).query({
            text: `select m.move from members m join leagues l on l.id = m.league_id
                where m.player_id = $1 and l.week = $2`,
            values: [me.playerId, open.week],
        });
        // The bottom tier never relegates; whether this player went up depends on the group.
        expect(rows).toHaveLength(1);
        expect([0, 1]).toContain(rows[0]?.move);
        const pushes = await pushesTo(token);
        expect(pushes[0]?.title).toMatch(/^You moved up to |^You stayed in /);
        expect(pushes[0]?.data?.url).toBe("rally:///league");

        // A second run finds nothing left to settle for this group.
        await post("/v1/dev/jobs/hourly", {});
        expect((await pushesTo(token, 2, 500)).length).toBe(1);
    });
});

describe("leaderboards", () => {
    it("ranks a country board, gives your place and says why a player is missing", async () => {
        const country = "IS";
        const top: TestPlayer = await makePlayerWith({ country });
        const second: TestPlayer = await makePlayerWith({ country });
        const hidden: TestPlayer = await makePlayerWith({ country });
        const filler: TestPlayer = await makePlayerWith({ country: "NO" });
        const fresh: TestPlayer = await makePlayerWith({ country });
        await placed(top.playerId, filler.playerId, 1900);
        await placed(second.playerId, filler.playerId, 1700);
        await placed(hidden.playerId, filler.playerId, 1800);
        await call("PATCH", "/v1/me", {
            jwt: hidden.jwt,
            body: { settings: { privacy: { leaderboards: false } } },
        });

        const board = await json(
            await call("GET", `/v1/leaderboards/sprint?scope=country&country=${country}`, {
                jwt: second.jwt,
            }),
            Leaderboard,
        );
        const ids = board.rows.map((r) => r.player.id);
        expect(ids.indexOf(top.playerId)).toBeLessThan(ids.indexOf(second.playerId));
        expect(ids).not.toContain(hidden.playerId);
        expect(board.you?.rank).toBe(board.rows.find((r) => r.player.id === second.playerId)?.rank);

        const hiddenView = await json(
            await call("GET", `/v1/leaderboards/sprint?scope=country`, { jwt: hidden.jwt }),
            Leaderboard,
        );
        expect(hiddenView.you).toBeNull();
        expect(hiddenView.ineligible).toBe("hidden");

        const freshView = await json(
            await call("GET", "/v1/leaderboards/sprint", { jwt: fresh.jwt }),
            Leaderboard,
        );
        expect(freshView.ineligible).toBe("provisional");
    });
});

describe("the daily for a guest", () => {
    it("lets a guest play today's daily", async () => {
        const guest = (await (await post("/v1/auth/guest", {})).json()) as { jwt: string };
        const day = utcDate(await serverNow());
        const opened = await json(await post("/v1/daily/open", { day }, guest.jwt), Daily);
        expect(opened.puzzle?.tiles).toHaveLength(5);
    });
});
