// The daily puzzle: the schedule, each player's one attempt, and the percentile among solvers.
import type { Driver, Statement } from "./driver.ts";
import { day, json, maybeText, maybeTime, num, numbers, text, time, type Row } from "./rows.ts";

export type Puzzle = { day: string; tiles: number[]; target: number; generator: number };

/** Adds scheduled puzzles; days already scheduled keep theirs. */
export function schedulePuzzles(puzzles: readonly Puzzle[]): Statement {
    return {
        text: `insert into puzzles (day, tiles, target, generator)
            select d, string_to_array(t, ',')::smallint[], target, generator
            from unnest($1::date[], $2::text[], $3::integer[], $4::smallint[]) as x(d, t, target, generator)
            on conflict (day) do nothing`,
        values: [
            puzzles.map((p) => p.day),
            puzzles.map((p) => p.tiles.join(",")),
            puzzles.map((p) => p.target),
            puzzles.map((p) => p.generator),
        ],
    };
}

/** An admin swap of a scheduled puzzle that nobody has opened yet. */
export function swapPuzzle(puzzle: Puzzle): Statement[] {
    return [
        {
            text: "select expect(not exists (select 1 from plays where day = $1), 'already played')",
            values: [puzzle.day],
        },
        {
            text: "update puzzles set tiles = $2, target = $3, generator = $4 where day = $1",
            values: [puzzle.day, puzzle.tiles, puzzle.target, puzzle.generator],
        },
    ];
}

function puzzle(row: Row): Puzzle {
    return {
        day: day(row, "day"),
        tiles: numbers(row, "tiles").map(Number),
        target: num(row, "target"),
        generator: num(row, "generator"),
    };
}

export async function puzzleFor(db: Driver, date: string): Promise<Puzzle | null> {
    const { rows } = await db.query({
        text: "select day::text as day, tiles, target, generator from puzzles where day = $1",
        values: [date],
    });
    return rows[0] ? puzzle(rows[0]) : null;
}

/** The schedule from `from` for `days` days, for the admin console. */
export async function schedule(db: Driver, from: string, days: number): Promise<Puzzle[]> {
    const { rows } = await db.query({
        text: `select day::text as day, tiles, target, generator from puzzles
            where day >= $1::date and day < $1::date + $2::integer order by day`,
        values: [from, days],
    });
    return rows.map(puzzle);
}

export type Play = {
    playerId: string;
    day: string;
    openedAt: string;
    closedAt: string | null;
    path: { a: number; op: string; b: number }[];
    five: (number | null)[];
};

/** Opens the day's attempt. The first open wins, so the server time can't be reset. */
export function openPlay(playerId: string, date: string, at: string): Statement {
    return {
        text: `insert into plays (player_id, day, opened_at) values ($1, $2, $3)
            on conflict do nothing`,
        values: [playerId, date, at],
    };
}

/** Closes the attempt with the steps taken; an attempt closes once. */
export function closePlay(input: {
    playerId: string;
    day: string;
    path: Play["path"];
    at: string;
}): Statement {
    return {
        text: `update plays set closed_at = $3, path = $4
            where player_id = $1 and day = $2 and closed_at is null`,
        values: [input.playerId, input.day, input.at, JSON.stringify(input.path)],
    };
}

/** Five a day times in ms, null for a miss. Written once. */
export function saveFive(
    playerId: string,
    date: string,
    five: readonly (number | null)[],
): Statement {
    return {
        text: "update plays set five = $3 where player_id = $1 and day = $2 and five is null",
        values: [playerId, date, five],
    };
}

export async function playFor(db: Driver, playerId: string, date: string): Promise<Play | null> {
    const { rows } = await db.query({
        text: `select player_id, day::text as day, opened_at, closed_at, path, five from plays
            where player_id = $1 and day = $2`,
        values: [playerId, date],
    });
    const row = rows[0];
    if (!row) return null;
    return {
        playerId: text(row, "player_id"),
        day: day(row, "day"),
        openedAt: time(row, "opened_at"),
        closedAt: maybeTime(row, "closed_at"),
        path: json<Play["path"]>(row, "path"),
        five: row.five === null ? [] : numbers(row, "five"),
    };
}

// A play is solved when its last step lands on the target. Paths are checked by the rules when
// they're written, so the last step's value is all SQL needs.
/** SQL for whether a play's path (a jsonb array of steps) ends on the puzzle's target. */
export function solvedSql(path: string, target: string): string {
    const step = `(${path} -> -1)`;
    return `(${step} is not null and ${target} = case ${step} ->> 'op'
        when '+' then (${step} ->> 'a')::integer + (${step} ->> 'b')::integer
        when '-' then (${step} ->> 'a')::integer - (${step} ->> 'b')::integer
        when '×' then (${step} ->> 'a')::integer * (${step} ->> 'b')::integer
        when '÷' then (${step} ->> 'a')::integer / nullif((${step} ->> 'b')::integer, 0)
    end)`;
}

const FINISHED = `
    select pl.player_id, jsonb_array_length(pl.path) as steps,
        extract(epoch from pl.closed_at - pl.opened_at) * 1000 as ms,
        coalesce(${solvedSql("pl.path", "z.target")}, false) as solved
    from plays pl join puzzles z on z.day = pl.day
    where pl.day = $1 and pl.closed_at is not null`;

/** The first scheduled puzzle's date: daily number 1. Null before any puzzle is scheduled. */
export async function firstDay(db: Driver): Promise<string | null> {
    const { rows } = await db.query({ text: "select min(day)::text as day from puzzles" });
    const row = rows[0];
    return row && row.day !== null ? day(row, "day") : null;
}

/**
 * The share of today's other finished players the player did better than, from 0 to 100: a
 * solver beats everyone who gave up or missed, and other solvers who took more steps, or the same
 * steps and more time. Ties don't count. Null when the player hasn't solved it or nobody else has
 * finished yet.
 */
export async function dailyPercentile(
    db: Driver,
    date: string,
    playerId: string,
): Promise<number | null> {
    const { rows } = await db.query({
        text: `with done as (${FINISHED}),
                me as (select * from done where player_id = $2 and solved)
            select (100.0 * count(*) filter (
                    where not o.solved or (o.steps, o.ms) > (me.steps, me.ms)
                ) / nullif(count(*), 0))::float8 as percentile
            from done o, me
            where o.player_id <> me.player_id`,
        values: [date, playerId],
    });
    const row = rows[0];
    return row && row.percentile !== null ? num(row, "percentile") : null;
}

/** The day's finished attempts by the player's accepted friends, for the daily's friends list. */
export async function friendsPlays(
    db: Driver,
    playerId: string,
    date: string,
): Promise<(Play & { username: string | null })[]> {
    const { rows } = await db.query({
        text: `select pl.player_id, p.username::text as username, pl.day::text as day, pl.opened_at,
                pl.closed_at, pl.path, pl.five
            from friends f
            join plays pl on pl.player_id = case when f.a = $1 then f.b else f.a end
            join players p on p.id = pl.player_id and p.deleted_at is null
            where (f.a = $1 or f.b = $1) and f.accepted_at is not null
                and pl.day = $2 and pl.closed_at is not null
            order by pl.closed_at`,
        values: [playerId, date],
    });
    return rows.map((row) => ({
        playerId: text(row, "player_id"),
        username: maybeText(row, "username"),
        day: day(row, "day"),
        openedAt: time(row, "opened_at"),
        closedAt: maybeTime(row, "closed_at"),
        path: json<Play["path"]>(row, "path"),
        five: row.five === null ? [] : numbers(row, "five"),
    }));
}

/** Attempts per day from `from` for `days` days, for the admin's schedule. */
export async function playsPerDay(
    db: Driver,
    from: string,
    days: number,
): Promise<Map<string, number>> {
    const { rows } = await db.query({
        text: `select day::text as day, count(*)::integer as plays from plays
            where day >= $1::date and day < $1::date + $2::integer group by day`,
        values: [from, days],
    });
    return new Map(rows.map((row) => [text(row, "day"), num(row, "plays")]));
}
