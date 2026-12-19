// Friends and blocks. A friendship is one row per pair, with the lower id in `a`.
import type { Driver, Statement } from "./driver.ts";
import { maybeText, maybeTime, num, text, time } from "./rows.ts";

function pair(x: string, y: string): [string, string] {
    return x < y ? [x, y] : [y, x];
}

export type Friend = {
    playerId: string;
    username: string | null;
    timezone: string;
    /** `asked`: you asked them; `asking`: they asked you. */
    state: "friends" | "asked" | "asking";
    since: string;
};

export async function friendsOf(db: Driver, playerId: string): Promise<Friend[]> {
    const { rows } = await db.query({
        text: `select case when f.a = $1 then f.b else f.a end as other, p.username::text as username,
                p.timezone, f.asker, f.asked_at, f.accepted_at
            from friends f
            join players p on p.id = case when f.a = $1 then f.b else f.a end
            where (f.a = $1 or f.b = $1) and p.deleted_at is null
            order by p.username`,
        values: [playerId],
    });
    return rows.map((row) => {
        const accepted = maybeTime(row, "accepted_at");
        return {
            playerId: text(row, "other"),
            username: maybeText(row, "username"),
            timezone: text(row, "timezone"),
            state: accepted ? "friends" : text(row, "asker") === playerId ? "asked" : "asking",
            since: accepted ?? time(row, "asked_at"),
        };
    });
}

/** Accepted friends' ids, for ghost picks, the friends board and presence. */
export async function friendIds(db: Driver, playerId: string): Promise<string[]> {
    const { rows } = await db.query({
        text: `select case when a = $1 then b else a end as other from friends
            where (a = $1 or b = $1) and accepted_at is not null`,
        values: [playerId],
    });
    return rows.map((row) => text(row, "other"));
}

/**
 * Sends a request. If the other player had already asked, this accepts it instead. Refused
 * between blocked players, which rolls the batch back.
 */
export function askFriend(asker: string, other: string, at: string): Statement[] {
    const [a, b] = pair(asker, other);
    return [
        {
            text: `select expect(not exists (
                    select 1 from blocks where (player_id = $1 and blocked_id = $2)
                        or (player_id = $2 and blocked_id = $1)
                ), 'blocked')`,
            values: [a, b],
        },
        {
            text: `insert into friends (a, b, asker, asked_at) values ($1, $2, $3, $4)
                on conflict (a, b) do update set accepted_at = coalesce(friends.accepted_at, $4)
                where friends.asker <> excluded.asker`,
            values: [a, b, asker, at],
        },
    ];
}

/** Accepts a request the other player sent. */
export function acceptFriend(playerId: string, asker: string, at: string): Statement {
    const [a, b] = pair(playerId, asker);
    return {
        text: `update friends set accepted_at = $4
            where a = $1 and b = $2 and asker = $3 and accepted_at is null`,
        values: [a, b, asker, at],
    };
}

/** Removes a friend, or declines or withdraws a request. */
export function removeFriend(x: string, y: string): Statement {
    const [a, b] = pair(x, y);
    return { text: "delete from friends where a = $1 and b = $2", values: [a, b] };
}

/** Blocking also ends any friendship or request between the two. */
export function block(playerId: string, blockedId: string, at: string): Statement[] {
    return [
        {
            text: `insert into blocks (player_id, blocked_id, at) values ($1, $2, $3)
                on conflict do nothing`,
            values: [playerId, blockedId, at],
        },
        removeFriend(playerId, blockedId),
    ];
}

export function unblock(playerId: string, blockedId: string): Statement {
    return {
        text: "delete from blocks where player_id = $1 and blocked_id = $2",
        values: [playerId, blockedId],
    };
}

/** Everyone the player has blocked or been blocked by: pairs that never meet. */
export async function blockedWith(db: Driver, playerId: string): Promise<string[]> {
    const { rows } = await db.query({
        text: `select blocked_id as other from blocks where player_id = $1
            union select player_id from blocks where blocked_id = $1`,
        values: [playerId],
    });
    return rows.map((row) => text(row, "other"));
}

/** Everyone the player has blocked, newest first. */
export async function blocksOf(
    db: Driver,
    playerId: string,
): Promise<{ playerId: string; username: string | null; at: string }[]> {
    const { rows } = await db.query({
        text: `select b.blocked_id, p.username::text as username, b.at from blocks b
            join players p on p.id = b.blocked_id
            where b.player_id = $1 order by b.at desc`,
        values: [playerId],
    });
    return rows.map((row) => ({
        playerId: text(row, "blocked_id"),
        username: maybeText(row, "username"),
        at: time(row, "at"),
    }));
}

/** Where two players stand: friends, a request either way, or nothing. */
export async function friendship(
    db: Driver,
    playerId: string,
    other: string,
): Promise<"none" | "friends" | "asked" | "asking"> {
    const [a, b] = pair(playerId, other);
    const { rows } = await db.query({
        text: "select asker, accepted_at from friends where a = $1 and b = $2",
        values: [a, b],
    });
    const row = rows[0];
    if (!row) return "none";
    if (maybeTime(row, "accepted_at")) return "friends";
    return text(row, "asker") === playerId ? "asked" : "asking";
}

/** Accepted friends, for the 500 limit. */
export async function friendCount(db: Driver, playerId: string): Promise<number> {
    const { rows } = await db.query({
        text: `select count(*)::integer as n from friends
            where (a = $1 or b = $1) and accepted_at is not null`,
        values: [playerId],
    });
    return rows[0] ? num(rows[0], "n") : 0;
}
