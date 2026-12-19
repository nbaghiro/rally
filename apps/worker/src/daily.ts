// The daily puzzle and five a day (product.md 2.11): `GET /v1/daily`, `POST /v1/daily/open`,
// which stamps the start on the server, and `POST /v1/daily/close`. Solved, steps, time and the
// share text are computed from `plays` with the rules; the percentile is SQL. A finished daily
// counts for the streak and earns XP. Past days open from the archive with Pro, unscored.
import { Hono } from "hono";

import { PRODUCT } from "@rally/brand/product";
import type { Daily, DailyClose, DailyResult } from "@rally/contract/daily";
import type { Driver } from "@rally/db/driver";
import {
    closePlay,
    dailyPercentile,
    firstDay,
    friendsPlays,
    openPlay,
    playFor,
    puzzleFor,
    saveFive,
    schedulePuzzles,
    type Play,
    type Puzzle,
} from "@rally/db/daily";
import { proFor } from "@rally/db/money";
import { playerById, type Player } from "@rally/db/players";
import { addDay } from "@rally/db/progress";
import { addDays, localDate, startOfDate, utcDate } from "@rally/rules/calendar";
import {
    DAILY_VERSION,
    boardFromValues,
    buildDailyPool,
    dailyNumber,
    dailyOutcome,
    fiveScore,
    isServableDay,
    shareText,
    type DailyPath,
} from "@rally/rules/daily";

import { ApiError, identify, parsed, queried, type App } from "./api.ts";
import { iso, now } from "./clock.ts";
import { database } from "./database.ts";
import { enrol } from "./league.ts";

/** A close that arrives later than this after the player's day ended is recorded as unsolved. */
export const LATE_CLOSE_MS = 10 * 60_000;

const FRIENDS_SHOWN = 50;

/** The puzzle for a date, scheduling it from the generator if the admin hasn't yet. */
async function puzzleOn(db: Driver, day: string): Promise<Puzzle> {
    const scheduled = await puzzleFor(db, day);
    if (scheduled) return scheduled;
    const [made] = buildDailyPool(DAILY_VERSION, day, 1);
    if (!made) throw new ApiError("server_error", "No puzzle for that day.");
    await db.query(schedulePuzzles([made]));
    return (await puzzleFor(db, day)) ?? made;
}

type Access = { player: Player; launch: string; number: number; archive: boolean };

/**
 * Who may see the day: today's dates anywhere on Earth for everyone, earlier days since launch
 * from the archive with Pro, and nothing ahead of the latest date anywhere.
 */
async function access(db: Driver, playerId: string, day: string, at: number): Promise<Access> {
    const player = await playerById(db, playerId);
    if (!player || player.deletedAt) throw new ApiError("not_found", "Finish signing up first.");
    const launch = (await firstDay(db)) ?? utcDate(at);
    if (day < launch) throw new ApiError("daily_not_servable", "There's no daily for that date.");
    const servable = isServableDay(day, at);
    if (!servable && day > utcDate(at)) {
        throw new ApiError("daily_not_servable", "That daily isn't out yet.");
    }
    if (!servable && !(await proFor(db, playerId)).pro) {
        throw new ApiError("pro_required", "Past dailies open with Pro.");
    }
    return { player, launch, number: dailyNumber(day, launch), archive: !servable };
}

function resultOf(puzzle: Puzzle, play: Play, percentile: number | null): DailyResult {
    const path = play.path as DailyPath;
    const outcome = dailyOutcome(
        puzzle,
        path,
        Date.parse(play.openedAt),
        Date.parse(play.closedAt ?? play.openedAt),
    );
    return {
        ...outcome,
        five: fiveScore(play.five),
        percentile,
        path,
    };
}

async function view(
    db: Driver,
    who: Access,
    day: string,
    at: number,
    archived?: { play: Play | null },
): Promise<Daily> {
    const puzzle = await puzzleOn(db, day);
    const play = archived ? archived.play : await playFor(db, who.player.id, day);
    const done = play?.closedAt != null;
    const result =
        play && done
            ? resultOf(
                  puzzle,
                  play,
                  archived ? null : await dailyPercentile(db, day, who.player.id),
              )
            : null;
    const friends = archived
        ? []
        : await Promise.all(
              (await friendsPlays(db, who.player.id, day))
                  .slice(0, FRIENDS_SHOWN)
                  .map(async (p) => {
                      const r = resultOf(puzzle, p, await dailyPercentile(db, day, p.playerId));
                      return {
                          player: { id: p.playerId, username: p.username },
                          result: {
                              solved: r.solved,
                              steps: r.steps,
                              closest: r.closest,
                              ms: r.ms,
                              five: r.five,
                              percentile: r.percentile,
                          },
                      };
                  }),
          );
    const today = localDate(at, who.player.timezone);
    return {
        day,
        number: Math.max(1, who.number),
        state: !play ? "open" : done ? "done" : "playing",
        puzzle: play ? { tiles: puzzle.tiles, target: puzzle.target } : null,
        openedAt: play?.openedAt ?? null,
        result,
        friends,
        nextAt: iso(startOfDate(addDays(today, 1), who.player.timezone)),
        share:
            result && play
                ? shareText({
                      name: PRODUCT.name,
                      number: Math.max(1, who.number),
                      target: puzzle.target,
                      outcome: result,
                      path: result.path,
                      five: play.five,
                  })
                : null,
        archive: who.archive,
    };
}

export const daily = new Hono<App>();

daily.get("/v1/daily", async (c) => {
    const me = await identify(c, "GET /v1/daily");
    const { day } = queried<{ day: string }>(c, "GET /v1/daily");
    const db = database(c.env);
    const at = now();
    const who = await access(db, me.playerId, day, at);
    return c.json<Daily>(await view(db, who, day, at, who.archive ? { play: null } : undefined));
});

daily.post("/v1/daily/open", async (c) => {
    const me = await identify(c, "POST /v1/daily/open");
    const { day } = await parsed<{ day: string }>(c, "POST /v1/daily/open");
    const db = database(c.env);
    const at = now();
    const who = await access(db, me.playerId, day, at);
    if (who.archive) {
        const opened: Play = {
            playerId: me.playerId,
            day,
            openedAt: iso(at),
            closedAt: null,
            path: [],
            five: [],
        };
        return c.json<Daily>(await view(db, who, day, at, { play: opened }));
    }
    await puzzleOn(db, day);
    await db.query(openPlay(me.playerId, day, iso(at)));
    return c.json<Daily>(await view(db, who, day, at));
});

daily.post("/v1/daily/close", async (c) => {
    const me = await identify(c, "POST /v1/daily/close");
    const input = await parsed<DailyClose>(c, "POST /v1/daily/close");
    const db = database(c.env);
    const at = now();
    const who = await access(db, me.playerId, input.day, at);
    const puzzle = await puzzleOn(db, input.day);
    const board = boardFromValues(puzzle.tiles, puzzle.target, input.path);
    if (!board) throw new ApiError("bad_request", "Those steps aren't possible with these tiles.");
    if (who.archive) {
        const play: Play = {
            playerId: me.playerId,
            day: input.day,
            openedAt: iso(at),
            closedAt: iso(at),
            path: input.path,
            five: input.five,
        };
        return c.json<DailyResult>(resultOf(puzzle, play, null));
    }
    const play = await playFor(db, me.playerId, input.day);
    if (!play) throw new ApiError("daily_not_open", "Open the daily before finishing it.");
    if (play.closedAt)
        throw new ApiError("daily_already_played", "This daily is already finished.");
    // The attempt can carry on offline, but a close long after the player's day ended can't
    // count as solved.
    const dayEnds = startOfDate(addDays(input.day, 1), who.player.timezone);
    const late = at > dayEnds + LATE_CLOSE_MS;
    const solvesAt = board.steps.findIndex((s) => s.value === puzzle.target);
    const path = late && solvesAt >= 0 ? input.path.slice(0, solvesAt) : input.path;
    const results = await db.transaction([
        closePlay({ playerId: me.playerId, day: input.day, path, at: iso(at) }),
        saveFive(me.playerId, input.day, input.five),
        addDay(me.playerId, input.day),
    ]);
    if ((results[0]?.rowCount ?? 0) === 0) {
        throw new ApiError("daily_already_played", "This daily is already finished.");
    }
    await enrol(db, me.playerId, at).catch(() => false);
    const closed = (await playFor(db, me.playerId, input.day)) ?? play;
    return c.json<DailyResult>(
        resultOf(puzzle, closed, await dailyPercentile(db, input.day, me.playerId)),
    );
});
