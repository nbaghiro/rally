import { expect, test } from "@playwright/test";

import { Daily, DailyResult } from "@rally/contract/daily";
import { Lobby } from "@rally/contract/profile";
import { addDays, utcDate } from "@rally/rules/calendar";
import { schedulePuzzles } from "@rally/db/daily";
import { dailyPuzzle } from "@rally/rules/daily";

import {
    call,
    database,
    errorCode,
    json,
    newPlayer,
    serverNow,
    setClock,
    solution,
    tidy,
    type Player,
} from "./rally.ts";

// The daily puzzle and five a day (product.md 2.11) for three friends on a day nobody else in
// the stack has played: the tiles only once the attempt is open, scoring on the server, the
// percentile against that day's players, friends' results, the share text and one try a day.

test.afterEach(tidy);

async function daily(player: Player, day: string): Promise<Daily> {
    return json(await call("GET", `/v1/daily?day=${day}`, { jwt: player.jwt }), Daily);
}

/** Puts days in the puzzle pool, as the schedule from launch does in production. */
async function schedule(days: string[]): Promise<void> {
    await database().query(
        schedulePuzzles(days.map((day) => ({ day, ...dailyPuzzle(1, day), generator: 1 }))),
    );
}

async function close(player: Player, body: object) {
    return call("POST", "/v1/daily/close", { jwt: player.jwt, body });
}

test("plays the daily and five a day, ranks it against the day's players and shares it @s2.11 @s4.1", async () => {
    // A day well ahead, different on every run, so this run's players are the day's only ones.
    // The pool starts from before today, as it does from launch day.
    const today = utcDate(Date.now());
    await schedule([today]);
    const ahead = 400 + Math.floor(Math.random() * 1500);
    await schedule([addDays(today, ahead - 3)]);
    await setClock(Date.parse(`${addDays(today, ahead)}T10:00:00Z`));
    const day = utcDate(await serverNow());
    const [a, b, c] = [
        await newPlayer({ prefix: "dailya" }),
        await newPlayer({ prefix: "dailyb" }),
        await newPlayer({ prefix: "dailyc" }),
    ];
    for (const other of [b, c]) {
        await call("POST", "/v1/friends", { jwt: a.jwt, body: { playerId: other.playerId } });
        await call("POST", `/v1/friends/${a.playerId}/accept`, { jwt: other.jwt, body: {} });
    }

    const before = await daily(a, day);
    expect(before).toMatchObject({ day, state: "open", puzzle: null, result: null });
    const opened = await json(
        await call("POST", "/v1/daily/open", { jwt: a.jwt, body: { day } }),
        Daily,
    );
    expect(opened.state).toBe("playing");
    const puzzle = opened.puzzle as { tiles: number[]; target: number };
    expect(puzzle).toEqual({
        tiles: dailyPuzzle(1, day).tiles,
        target: dailyPuzzle(1, day).target,
    });
    const path = solution(puzzle.tiles, puzzle.target);
    const mine = await json(
        await close(a, { day, path, gaveUp: false, five: [900, 1100, null, 1000, 1200] }),
        DailyResult,
    );
    expect(mine).toMatchObject({
        solved: true,
        steps: path.length,
        five: { correct: 4, ms: 4200 },
    });
    expect(mine.percentile).toBeNull();
    expect(
        await errorCode(await close(a, { day, path, gaveUp: false, five: [1, 1, 1, 1, 1] })),
    ).toBe("daily_already_played");

    // B gives up, C closes without opening first.
    await call("POST", "/v1/daily/open", { jwt: b.jwt, body: { day } });
    const gaveUp = await json(
        await close(b, { day, path: [], gaveUp: true, five: [null, null, null, null, null] }),
        DailyResult,
    );
    expect(gaveUp.solved).toBe(false);
    expect(
        await errorCode(await close(c, { day, path, gaveUp: false, five: [1, 1, 1, 1, 1] })),
    ).toBe("daily_not_open");

    const done = await daily(a, day);
    expect(done.state).toBe("done");
    expect(done.result?.percentile).toBe(100);
    expect(done.friends.map((f) => f.player.id)).toEqual([b.playerId]);
    expect(done.share).toMatch(
        new RegExp(`^Rally Daily ${done.number} · ${puzzle.target} in ${path.length} step`),
    );
    expect(done.share?.split("\n")[2]).toBe("🟩🟩⬜🟩🟩");
    const lobby = await json(await call("GET", "/v1/lobby", { jwt: a.jwt }), Lobby);
    expect(lobby.daily).toMatchObject({ day, state: "done", number: done.number });
    expect(lobby.streak).toMatchObject({ current: 1, playedToday: true });

    // Tomorrow's daily isn't out yet; a past day opens only from the Pro archive.
    expect(
        await errorCode(await call("GET", `/v1/daily?day=${addDays(day, 2)}`, { jwt: a.jwt })),
    ).toBe("daily_not_servable");
    expect(
        await errorCode(await call("GET", `/v1/daily?day=${addDays(day, -3)}`, { jwt: c.jwt })),
    ).toBe("pro_required");
});

test("refuses a step that isn't possible on the board @s2.11", async () => {
    const me = await newPlayer({ prefix: "dailyd" });
    const day = utcDate(await serverNow());
    await schedule([day]);
    await call("POST", "/v1/daily/open", { jwt: me.jwt, body: { day } });
    const bad = await close(me, {
        day,
        path: [{ a: 999, op: "+", b: 1 }],
        gaveUp: true,
        five: [null, null, null, null, null],
    });
    expect(await errorCode(bad)).toBe("bad_request");
});
