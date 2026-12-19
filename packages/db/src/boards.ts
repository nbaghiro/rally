// Leaderboards: ranked reads over the `boards` view, the friends board, and why a player is
// missing from a board.
import type { Driver } from "./driver.ts";
import type { Mode } from "./matches.ts";
import { bool, maybeText, num, text } from "./rows.ts";

export type BoardRow = {
    rank: number;
    playerId: string;
    username: string;
    country: string | null;
    rating: number;
};

export type Place = { rank: number; of: number; rating: number };

/** The top of a global or country board, ties sharing a rank. */
export async function board(
    db: Driver,
    input: { mode: Mode; country?: string | null; limit: number },
): Promise<BoardRow[]> {
    const country = input.country ?? null;
    const { rows } = await db.query({
        text: `select ${country === null ? "rank" : "country_rank"} as rank, player_id,
                username::text as username, country, rating
            from boards
            where mode = $1 and ($2::text is null or country = $2)
            order by rating desc, username
            limit $3`,
        values: [input.mode, country, input.limit],
    });
    return rows.map((row) => ({
        rank: num(row, "rank"),
        playerId: text(row, "player_id"),
        username: text(row, "username"),
        country: maybeText(row, "country"),
        rating: num(row, "rating"),
    }));
}

/** A player's place on the global board, or within their country, if they're eligible. */
export async function place(
    db: Driver,
    input: { mode: Mode; playerId: string; country?: boolean },
): Promise<Place | null> {
    const { rows } = await db.query({
        text: input.country
            ? "select country_rank as rank, country_ranked as of, rating from boards where mode = $1 and player_id = $2"
            : "select rank, ranked as of, rating from boards where mode = $1 and player_id = $2",
        values: [input.mode, input.playerId],
    });
    const row = rows[0];
    return row ? { rank: num(row, "rank"), of: num(row, "of"), rating: num(row, "rating") } : null;
}

/** The player and their accepted friends with a rating in the mode, everyone shown. */
export async function friendsBoard(db: Driver, mode: Mode, playerId: string): Promise<BoardRow[]> {
    const { rows } = await db.query({
        text: `with circle as (
                select $2::uuid as id
                union select case when f.a = $2 then f.b else f.a end
                from friends f where (f.a = $2 or f.b = $2) and f.accepted_at is not null
            )
            select rank() over (order by r.rating desc)::integer as rank, p.id as player_id,
                p.username::text as username, p.country, r.rating
            from circle c
            join players p on p.id = c.id and p.deleted_at is null and p.username is not null
            join ratings r on r.player_id = p.id and r.mode = $1
            order by r.rating desc, p.id`,
        values: [mode, playerId],
    });
    return rows.map((row) => ({
        rank: num(row, "rank"),
        playerId: text(row, "player_id"),
        username: text(row, "username"),
        country: maybeText(row, "country"),
        rating: num(row, "rating"),
    }));
}

export type Ineligible = "provisional" | "inactive" | "hidden" | "held";

/**
 * Why a player isn't on a mode's board, in the order the screen explains them, or null when
 * they're on it. Mirrors the conditions in the `boards` view.
 */
export async function ineligible(
    db: Driver,
    mode: Mode,
    playerId: string,
): Promise<Ineligible | null> {
    const { rows } = await db.query({
        text: `select
                exists (select 1 from boards where mode = $1 and player_id = $2) as listed,
                coalesce(g.games, 0) >= 10
                    and coalesce(displayed_deviation(r.deviation, r.volatility, r.played_at, now()) <= 110, false)
                    as placed,
                exists (
                    select 1 from seats s join matches m on m.id = s.match_id
                    where s.player_id = $2 and m.mode = $1 and s.rating_after is not null
                        and s.match_id >= uuidv7_floor(now() - interval '31 days')
                        and m.ended_at > now() - interval '30 days'
                ) as active,
                coalesce(p.settings #>> '{privacy,leaderboards}', 'true') = 'false' as hidden,
                exists (
                    select 1 from holds h where h.player_id = $2 and (h.held or h.banned)
                ) as held
            from players p
            left join ratings r on r.player_id = p.id and r.mode = $1
            left join games g on g.player_id = p.id and g.mode = $1
            where p.id = $2`,
        values: [mode, playerId],
    });
    const row = rows[0];
    if (!row || bool(row, "listed")) return null;
    if (!bool(row, "placed")) return "provisional";
    if (!bool(row, "active")) return "inactive";
    if (bool(row, "hidden")) return "hidden";
    if (bool(row, "held")) return "held";
    return null;
}
