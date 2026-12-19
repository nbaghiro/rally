// The ghost pool, human floors and pace statistics: the matchmaking reads over recorded play.
import type { Driver, Statement } from "./driver.ts";
import type { Mode } from "./matches.ts";
import { json, maybeText, num, numbers, text, time } from "./rows.ts";

export const GHOST_RANGE = 100;
export const GHOST_MAX_USES = 50;

export type Ghost = {
    matchId: string;
    seat: number;
    playerId: string;
    username: string | null;
    mode: Mode;
    generator: number;
    seed: number;
    settings: Record<string, unknown>;
    /** The recorded player's rating and deviation at the time of the run. */
    rating: number;
    deviation: number;
    /** Every seat's rating going into the recorded match, by seat, for the question band. */
    seatRatings: (number | null)[];
    recordedAt: string;
};

/**
 * The eligible run nearest `rating` within `range`, the more recent on a tie. The pool comes
 * from the `ghosts` view; the per-seeker rules (never their own run, a friend's, a blocked
 * player's or one they've met) and the use limit are checked live.
 */
export async function pickGhost(
    db: Driver,
    input: { mode: Mode; rating: number; seekerId: string; range?: number },
): Promise<Ghost | null> {
    const { rows } = await db.query({
        text: `select g.match_id, g.seat, g.player_id, p.username::text as username, g.mode,
                g.generator, g.seed::float8 as seed, g.settings, g.rating, g.recorded_at,
                coalesce(rs.deviation, 350) as deviation,
                (select array_agg(o.rating order by o.seat) from seats o
                    where o.match_id = g.match_id) as seat_ratings
            from ghosts g
            join players p on p.id = g.player_id
            join seats rs on rs.match_id = g.match_id and rs.seat = g.seat
            where g.mode = $1 and abs(g.rating - $2) <= $3
                and g.player_id <> $4
                and p.deleted_at is null
                and not exists (
                    select 1 from friends f where f.accepted_at is not null
                        and f.a = least($4::uuid, g.player_id) and f.b = greatest($4::uuid, g.player_id)
                )
                and not exists (
                    select 1 from blocks b
                    where (b.player_id = $4 and b.blocked_id = g.player_id)
                        or (b.player_id = g.player_id and b.blocked_id = $4)
                )
                and not exists (
                    select 1 from seats me
                    join seats gs on gs.match_id = me.match_id
                    where me.player_id = $4 and gs.ghost_match = g.match_id and gs.ghost_seat = g.seat
                )
                and not exists (
                    select 1 from holds h where h.player_id = g.player_id and (h.held or h.banned)
                )
                and (
                    select count(*) from seats u where u.ghost_match = g.match_id and u.ghost_seat = g.seat
                ) < $5
            order by abs(g.rating - $2), g.recorded_at desc
            limit 1`,
        values: [
            input.mode,
            input.rating,
            input.range ?? GHOST_RANGE,
            input.seekerId,
            GHOST_MAX_USES,
        ],
    });
    const row = rows[0];
    if (!row) return null;
    return {
        matchId: text(row, "match_id"),
        seat: num(row, "seat"),
        playerId: text(row, "player_id"),
        username: maybeText(row, "username"),
        mode: text(row, "mode") as Mode,
        generator: num(row, "generator"),
        seed: num(row, "seed"),
        settings: json<Record<string, unknown>>(row, "settings"),
        rating: num(row, "rating"),
        deviation: num(row, "deviation"),
        seatRatings: numbers(row, "seat_ratings"),
        recordedAt: time(row, "recorded_at"),
    };
}

/** The recorded answers a ghost plays back, in order. */
export async function ghostRun(
    db: Driver,
    matchId: string,
    seat: number,
): Promise<
    { idx: number; template: number; ms: number | null; wrong: number; value: number | null }[]
> {
    const { rows } = await db.query({
        text: `select idx, template, ms, wrong, value from answers
            where match_id = $1 and seat = $2 order by idx`,
        values: [matchId, seat],
    });
    return rows.map((row) => ({
        idx: num(row, "idx"),
        template: num(row, "template"),
        ms: row.ms === null ? null : num(row, "ms"),
        wrong: num(row, "wrong"),
        value: row.value === null ? null : num(row, "value"),
    }));
}

/** Every 10 minutes. Concurrently, so `Queue` can keep reading the pool while it refreshes. */
export const refreshGhosts: Statement = { text: "refresh materialized view concurrently ghosts" };

/** Nightly. */
export const refreshFloors: Statement = { text: "refresh materialized view concurrently floors" };

/** The human floor per template in a mode, loaded into `Duel` at the start of a match. */
export async function floorsFor(db: Driver, mode: Mode): Promise<Map<number, number>> {
    const { rows } = await db.query({
        text: "select template, ms from floors where mode = $1",
        values: [mode],
    });
    return new Map(rows.map((row) => [num(row, "template"), num(row, "ms")]));
}

export type PaceStat = { template: number; median: number; spread: number; answers: number };

/**
 * Verified answer times per template from rated players within ±100 of `rating` in the last 30
 * days: the median, and the spread as the standard deviation of the log time. For pace lines
 * and the weak-spot comparison.
 */
export async function paceStats(db: Driver, mode: Mode, rating: number): Promise<PaceStat[]> {
    const { rows } = await db.query({
        text: `select a.template,
                percentile_cont(0.5) within group (order by a.ms) as median,
                coalesce(stddev_samp(ln(a.ms)), 0) as spread,
                count(*)::integer as answers
            from answers a
            join seats s on s.match_id = a.match_id and s.seat = a.seat
            join matches m on m.id = a.match_id
            where a.match_id >= uuidv7_floor(now() - interval '30 days')
                and m.mode = $1 and m.rated and m.ending = 'finished'
                and s.player_id is not null and abs(s.rating - $2) <= 100
                and a.ms > 0
                and not exists (
                    select 1 from holds h where h.player_id = s.player_id and (h.held or h.banned)
                )
            group by a.template
            having count(*) >= 20
            order by a.template`,
        values: [mode, rating],
    });
    return rows.map((row) => ({
        template: num(row, "template"),
        median: num(row, "median"),
        spread: num(row, "spread"),
        answers: num(row, "answers"),
    }));
}

export type Usual = {
    mode: Mode;
    template: number;
    medianMs: number | null;
    answers: number;
    accuracy: number;
};

/** "Your usual" per template, from the `usuals` view. */
export async function usuals(db: Driver, playerId: string, mode?: Mode): Promise<Usual[]> {
    const { rows } = await db.query({
        text: `select mode, template, median_ms, answers, accuracy from usuals
            where player_id = $1 and ($2::mode is null or mode = $2::mode)
            order by mode, template`,
        values: [playerId, mode ?? null],
    });
    return rows.map((row) => ({
        mode: text(row, "mode") as Mode,
        template: num(row, "template"),
        medianMs: row.median_ms === null ? null : num(row, "median_ms"),
        answers: num(row, "answers"),
        accuracy: num(row, "accuracy"),
    }));
}
