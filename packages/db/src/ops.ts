// What the admin console reads for live operations and player lookup: rated games and how many
// were against ghosts, where duels ran, and players by username or id.
import type { Driver } from "./driver.ts";
import type { Mode } from "./matches.ts";
import { bool, maybeText, num, text, time } from "./rows.ts";

/** Rated games per mode since a time, and how many of them were against a ghost. */
export async function ratedShare(
    db: Driver,
    since: string,
): Promise<{ mode: Mode; games: number; ghost: number }[]> {
    const { rows } = await db.query({
        text: `select mode::text as mode, count(*)::integer as games,
                count(*) filter (where kind = 'ghost')::integer as ghost
            from matches
            where rated and ending <> 'void' and ended_at >= $1
                and id >= uuidv7_floor($1::timestamptz - interval '1 hour')
            group by mode order by mode`,
        values: [since],
    });
    return rows.map((row) => ({
        mode: text(row, "mode") as Mode,
        games: num(row, "games"),
        ghost: num(row, "ghost"),
    }));
}

/** Matches that ended since a time, by the Cloudflare location their `Duel` ran in. */
export async function colos(db: Driver, since: string): Promise<{ colo: string; count: number }[]> {
    const { rows } = await db.query({
        text: `select colo, count(*)::integer as count from matches
            where id >= uuidv7_floor($1::timestamptz - interval '1 hour') and ended_at >= $1
            group by colo order by count desc, colo`,
        values: [since],
    });
    return rows.map((row) => ({ colo: text(row, "colo"), count: num(row, "count") }));
}

export type FoundPlayer = {
    id: string;
    username: string | null;
    guest: boolean;
    deleted: boolean;
    createdAt: string;
};

/** Players whose username starts with `q`, or whose id is one of `ids`, best match first. */
export async function findPlayers(
    db: Driver,
    q: string,
    ids: readonly string[] = [],
    limit = 25,
): Promise<FoundPlayer[]> {
    const prefix = q.replace(/[\\%_]/g, (c) => `\\${c}`);
    const { rows } = await db.query({
        text: `select id::text as id, username::text as username, signed_up_at is null as guest,
                deleted_at is not null as deleted, created_at
            from players
            where id::text = any($2::text[])
                or ($1 <> '' and username::text ilike $1 || '%')
            order by (username::text = $4) desc, username nulls last
            limit $3`,
        values: [prefix, ids, limit, q],
    });
    return rows.map((row) => ({
        id: text(row, "id"),
        username: maybeText(row, "username"),
        guest: bool(row, "guest"),
        deleted: bool(row, "deleted"),
        createdAt: time(row, "created_at"),
    }));
}
