// The `ratings` cache: reading it for matchmaking and the result write, the per-mode facts a
// profile needs, admin resets and refunds, and rebuilding it from `seats` and `audits`.
import type { Driver, Statement } from "./driver.ts";
import { ratingWrite, type Mode } from "./matches.ts";
import { maybeNum, num, text, time, type Row } from "./rows.ts";

/** Audit actions that set a rating directly. Their `data` holds `mode`, `rating`, `deviation`
 * and `volatility`. */
export const RATING_ACTIONS = ["rating.reset", "rating.refund"] as const;

export type CurrentRating = {
    playerId: string;
    mode: Mode;
    rating: number;
    deviation: number;
    volatility: number;
    playedAt: string;
};

function current(row: Row): CurrentRating {
    return {
        playerId: text(row, "player_id"),
        mode: text(row, "mode") as Mode,
        rating: num(row, "rating"),
        deviation: num(row, "deviation"),
        volatility: num(row, "volatility"),
        playedAt: time(row, "played_at"),
    };
}

/** The stored Glicko-2 state of each player in a mode; players with none are left out. */
export async function ratingsFor(
    db: Driver,
    playerIds: readonly string[],
    mode: Mode,
): Promise<CurrentRating[]> {
    const { rows } = await db.query({
        text: `select player_id, mode, rating, deviation, volatility, played_at from ratings
            where player_id = any($1::uuid[]) and mode = $2`,
        values: [playerIds, mode],
    });
    return rows.map(current);
}

export type RatingCard = CurrentRating & { games: number };

/**
 * Each player's stored state in a mode with their rated game count, for matchmaking tickets,
 * plates and the result write. Players with no row yet are left out; callers start them at the
 * rules' starting rating.
 */
export async function ratingCards(
    db: Driver,
    playerIds: readonly string[],
    mode: Mode,
): Promise<RatingCard[]> {
    const { rows } = await db.query({
        text: `select r.player_id, r.mode, r.rating, r.deviation, r.volatility, r.played_at,
                coalesce(g.games, 0) as games
            from ratings r
            left join games g on g.player_id = r.player_id and g.mode = r.mode
            where r.player_id = any($1::uuid[]) and r.mode = $2`,
        values: [playerIds, mode],
    });
    return rows.map((row) => ({ ...current(row), games: num(row, "games") }));
}

export type ModeFacts = {
    mode: Mode;
    rating: number;
    deviation: number;
    volatility: number;
    playedAt: string;
    games: number;
    peak: number | null;
    /** After-ratings of every rated game in time order, for divisions with the demotion margin. */
    history: number[];
    /** The change from the last rated game. */
    lastChange: number | null;
};

/** What a profile or the lobby needs per mode; the rules turn it into divisions and "?". */
export async function modeFacts(db: Driver, playerId: string): Promise<ModeFacts[]> {
    const { rows } = await db.query({
        text: `select r.mode, r.rating, r.deviation, r.volatility, r.played_at,
                coalesce(g.games, 0) as games, g.peak,
                coalesce((
                    select array_agg(s.rating_after order by s.match_id)
                    from seats s join matches m on m.id = s.match_id
                    where s.player_id = r.player_id and m.mode = r.mode
                        and s.rating_after is not null and m.ending <> 'void'
                ), '{}') as history,
                (
                    select s.rating_after - s.rating
                    from seats s join matches m on m.id = s.match_id
                    where s.player_id = r.player_id and m.mode = r.mode
                        and s.rating_after is not null and m.ending <> 'void'
                    order by s.match_id desc limit 1
                ) as last_change
            from ratings r
            left join games g on g.player_id = r.player_id and g.mode = r.mode
            where r.player_id = $1
            order by array_position(array['sprint', 'reach', 'recall']::mode[], r.mode)`,
        values: [playerId],
    });
    return rows.map((row) => ({
        mode: text(row, "mode") as Mode,
        rating: num(row, "rating"),
        deviation: num(row, "deviation"),
        volatility: num(row, "volatility"),
        playedAt: time(row, "played_at"),
        games: num(row, "games"),
        peak: maybeNum(row, "peak"),
        history: (row.history as unknown[]).map(Number),
        lastChange: maybeNum(row, "last_change"),
    }));
}

/**
 * An admin reset or a fair-play refund: the new state goes on `ratings` and into `audits` in one
 * batch, so `rebuild-ratings` can replay it.
 */
export function setRating(input: {
    staff: string;
    action: (typeof RATING_ACTIONS)[number];
    playerId: string;
    mode: Mode;
    rating: number;
    deviation: number;
    volatility: number;
    reason: string;
    at: string;
    /** More facts for the entry, such as `notice: true` when the player is told. */
    data?: Record<string, unknown>;
    /** The audit entry's id, when the caller refers to it, as a notice's email does. */
    id?: string;
}): Statement[] {
    return [
        {
            text: `insert into audits (id, staff, action, target, reason, data, at)
                values (coalesce($7::uuid, gen_random_uuid()), $1, $2, $3, $4, $5, $6)`,
            values: [
                input.staff,
                input.action,
                input.playerId,
                input.reason,
                JSON.stringify({
                    ...input.data,
                    mode: input.mode,
                    rating: input.rating,
                    deviation: input.deviation,
                    volatility: input.volatility,
                }),
                input.at,
                input.id ?? null,
            ],
        },
        ratingWrite(input, input.mode, input.at),
    ];
}

// The latest rating state per player and mode: the after-values of the last rated seat or the
// last reset or refund in `audits`, whichever came later.
const REBUILT = `
    with states as (
        select s.player_id, m.mode, s.rating_after as rating, s.deviation_after as deviation,
            s.volatility_after as volatility, m.ended_at as played_at
        from seats s join matches m on m.id = s.match_id
        where s.player_id is not null and s.rating_after is not null
        union all
        select p.id, (a.data ->> 'mode')::mode, (a.data ->> 'rating')::real,
            (a.data ->> 'deviation')::real, (a.data ->> 'volatility')::real, a.at
        from audits a join players p on p.id::text = a.target
        where a.action = any($1::text[])
    )
    select distinct on (player_id, mode) player_id, mode, rating, deviation, volatility, played_at
    from states
    order by player_id, mode, played_at desc`;

/** The ratings table as `seats` and `audits` say it should be. */
export async function rebuiltRatings(db: Driver): Promise<CurrentRating[]> {
    const { rows } = await db.query({ text: REBUILT, values: [RATING_ACTIONS] });
    return rows.map(current);
}

export type Mismatch = {
    playerId: string;
    mode: Mode;
    stored: CurrentRating | null;
    rebuilt: CurrentRating | null;
};

/** Every row where `ratings` differs from the rebuilt state. Empty when they agree. */
export async function ratingMismatches(db: Driver): Promise<Mismatch[]> {
    const { rows } = await db.query({
        text: `with rebuilt as (${REBUILT})
            select coalesce(r.player_id, b.player_id) as player_id,
                coalesce(r.mode, b.mode) as mode,
                r.rating as r_rating, r.deviation as r_deviation, r.volatility as r_volatility,
                r.played_at as r_played_at,
                b.rating as b_rating, b.deviation as b_deviation, b.volatility as b_volatility,
                b.played_at as b_played_at
            from ratings r
            full join rebuilt b on b.player_id = r.player_id and b.mode = r.mode
            where r.player_id is null or b.player_id is null
                or r.rating is distinct from b.rating
                or r.deviation is distinct from b.deviation
                or r.volatility is distinct from b.volatility
                or r.played_at is distinct from b.played_at
            order by 1, 2`,
        values: [RATING_ACTIONS],
    });
    const side = (row: Row, prefix: "r" | "b"): CurrentRating | null =>
        row[`${prefix}_rating`] === null
            ? null
            : {
                  playerId: text(row, "player_id"),
                  mode: text(row, "mode") as Mode,
                  rating: num(row, `${prefix}_rating`),
                  deviation: num(row, `${prefix}_deviation`),
                  volatility: num(row, `${prefix}_volatility`),
                  playedAt: time(row, `${prefix}_played_at`),
              };
    return rows.map((row) => ({
        playerId: text(row, "player_id"),
        mode: text(row, "mode") as Mode,
        stored: side(row, "r"),
        rebuilt: side(row, "b"),
    }));
}

/** Replaces `ratings` with the rebuilt state, in one transaction. */
export function rebuildRatings(): Statement[] {
    return [
        {
            text: `delete from ratings r where not exists (
                select 1 from (${REBUILT}) b where b.player_id = r.player_id and b.mode = r.mode)`,
            values: [RATING_ACTIONS],
        },
        {
            text: `insert into ratings (player_id, mode, rating, deviation, volatility, played_at)
                select * from (${REBUILT}) b
                on conflict (player_id, mode) do update set
                    rating = excluded.rating, deviation = excluded.deviation,
                    volatility = excluded.volatility, played_at = excluded.played_at`,
            values: [RATING_ACTIONS],
        },
    ];
}
