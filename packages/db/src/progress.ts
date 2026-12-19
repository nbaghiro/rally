// The facts progress is computed from: streak days, outages, practice drills and the activities
// XP and league points come from. The rules package turns these into streaks, XP and levels.
import { solvedSql } from "./daily.ts";
import type { Driver, Statement } from "./driver.ts";
import type { Mode } from "./matches.ts";
import { bool, day, maybeNum, maybeText, num, text, time } from "./rows.ts";

export function addDay(playerId: string, date: string): Statement {
    return {
        text: "insert into days (player_id, day) values ($1, $2) on conflict do nothing",
        values: [playerId, date],
    };
}

/** The player's streak days, oldest first, from `since` if given. */
export async function daysFor(db: Driver, playerId: string, since?: string): Promise<string[]> {
    const { rows } = await db.query({
        text: `select day::text as day from days
            where player_id = $1 and ($2::date is null or day >= $2::date) order by day`,
        values: [playerId, since ?? null],
    });
    return rows.map((row) => day(row, "day"));
}

/** Streak days for many players at once, oldest first, for the friends list. */
export async function daysForMany(
    db: Driver,
    playerIds: readonly string[],
): Promise<Map<string, string[]>> {
    const found = new Map<string, string[]>(playerIds.map((id) => [id, []]));
    if (playerIds.length === 0) return found;
    const { rows } = await db.query({
        text: `select player_id, day::text as day from days
            where player_id = any($1::uuid[]) order by player_id, day`,
        values: [playerIds],
    });
    for (const row of rows) found.get(text(row, "player_id"))?.push(day(row, "day"));
    return found;
}

export function addOutage(startsAt: string, endsAt: string): Statement {
    return {
        text: "insert into outages (starts_at, ends_at) values ($1, $2) on conflict do nothing",
        values: [startsAt, endsAt],
    };
}

export async function outages(db: Driver): Promise<{ startsAt: string; endsAt: string }[]> {
    const { rows } = await db.query({
        text: "select starts_at, ends_at from outages order by starts_at",
    });
    return rows.map((row) => ({ startsAt: time(row, "starts_at"), endsAt: time(row, "ends_at") }));
}

export type Drill = {
    id: string;
    playerId: string;
    mode: Mode;
    template: number | null;
    startedAt: string;
    ms: (number | null)[];
};

/** A finished drill or pace line from the device. A repeated upload is ignored. */
export function saveDrill(drill: Drill): Statement {
    return {
        text: `insert into drills (id, player_id, mode, template, started_at, ms)
            values ($1, $2, $3, $4, $5, $6) on conflict (id) do nothing`,
        values: [drill.id, drill.playerId, drill.mode, drill.template, drill.startedAt, drill.ms],
    };
}

/**
 * Everything that earns XP, in time order: rated and unrated duels, daily attempts, five a day
 * and drills. The rules turn these into XP with the caps, the level, and league points for a
 * week. Void matches and aborts earn nothing and are left out; a rated duel against a ghost has
 * no opponent id.
 */
export type ActivityFact =
    | {
          kind: "rated";
          playerId: string;
          at: string;
          result: number | null;
          opponentId: string | null;
          ghost: boolean;
      }
    | { kind: "unrated"; playerId: string; at: string }
    | { kind: "daily"; playerId: string; at: string; day: string; solved: boolean }
    | { kind: "five"; playerId: string; at: string; day: string; five: (number | null)[] }
    | { kind: "drill"; playerId: string; at: string };

export async function activities(
    db: Driver,
    playerIds: readonly string[],
    from: string | null,
    to: string | null,
): Promise<ActivityFact[]> {
    const { rows } = await db.query({
        text: `with window_ as (
                select coalesce($2::timestamptz, '-infinity') as starts,
                    coalesce($3::timestamptz, 'infinity') as ends
            )
            select 'duel' as source, s.player_id, m.ended_at as at, m.rated, s.result::float8 as result,
                o.player_id as opponent_id, (o.ghost_match is not null) as ghost,
                null::text as day, null::integer[] as five, null::boolean as solved
            from window_ w, seats s
            join matches m on m.id = s.match_id
            left join lateral (
                select * from seats x where x.match_id = s.match_id and x.seat <> s.seat
                order by x.seat limit 1
            ) o on true
            where s.player_id = any($1::uuid[])
                and m.ending not in ('void', 'abort')
                and m.ended_at >= w.starts and m.ended_at < w.ends
            union all
            select 'daily', p.player_id, p.closed_at, null, null, null, null, p.day::text, p.five,
                coalesce(${solvedSql("p.path", "z.target")}, false)
            from window_ w, plays p
            left join puzzles z on z.day = p.day
            where p.player_id = any($1::uuid[]) and p.closed_at is not null
                and p.closed_at >= w.starts and p.closed_at < w.ends
            union all
            select 'drill', d.player_id, d.started_at, null, null, null, null, null, null, null
            from window_ w, drills d
            where d.player_id = any($1::uuid[])
                and d.started_at >= w.starts and d.started_at < w.ends
            order by at`,
        values: [playerIds, from, to],
    });
    const facts: ActivityFact[] = [];
    for (const row of rows) {
        const playerId = text(row, "player_id");
        const at = time(row, "at");
        const source = text(row, "source");
        if (source === "duel") {
            if (bool(row, "rated")) {
                facts.push({
                    kind: "rated",
                    playerId,
                    at,
                    result: maybeNum(row, "result"),
                    opponentId: maybeText(row, "opponent_id"),
                    ghost: bool(row, "ghost"),
                });
            } else {
                facts.push({ kind: "unrated", playerId, at });
            }
        } else if (source === "daily") {
            const date = day(row, "day");
            facts.push({ kind: "daily", playerId, at, day: date, solved: bool(row, "solved") });
            if (row.five !== null) {
                const five = (row.five as unknown[]).map((v) =>
                    v === null ? null : num({ v }, "v"),
                );
                facts.push({ kind: "five", playerId, at, day: date, five });
            }
        } else {
            facts.push({ kind: "drill", playerId, at });
        }
    }
    return facts;
}
