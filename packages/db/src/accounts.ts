// Guest to account merge and account deletion (product.md 1.4 and 5.1, plan.md "Guests" and
// "Sign-out and deletion").
import type { Driver, Statement } from "./driver.ts";
import { maybeNum, num, text, time } from "./rows.ts";

/** Days between asking for deletion and the rows going. Signing back in cancels it. */
export const DELETION_DAYS = 30;

/** The guest's first duel, rated at ghost weight when it becomes a new account's first game. */
export type FirstDuel = {
    matchId: string;
    seat: number;
    rating: number;
    deviation: number;
    ratingAfter: number;
    deviationAfter: number;
    volatilityAfter: number;
    /** When the duel ended, which becomes the rating's `played_at`. */
    endedAt: string;
};

/** The guest's first Sprint ghost duel, with what's needed to rate it, or null if there is none. */
export type GuestDuel = {
    matchId: string;
    seat: number;
    /** 1, 0.5 or 0 for the guest. */
    result: number;
    /** The recorded player's rating and deviation when the ghost run was played. */
    ghostRating: number;
    ghostDeviation: number;
    endedAt: string;
};

export async function guestFirstDuel(db: Driver, guestId: string): Promise<GuestDuel | null> {
    const { rows } = await db.query({
        text: `select s.match_id, s.seat, s.result::float8 as result, m.ended_at,
                coalesce(g.rating, src.rating, src.rating_after) as ghost_rating,
                coalesce(g.deviation, src.deviation, src.deviation_after) as ghost_deviation
            from seats s
            join matches m on m.id = s.match_id
            join seats g on g.match_id = s.match_id and g.seat <> s.seat and g.ghost_match is not null
            join seats src on src.match_id = g.ghost_match and src.seat = g.ghost_seat
            where s.player_id = $1 and m.kind = 'ghost' and m.mode = 'sprint' and not m.rated
                and m.ending <> 'void' and s.result is not null and s.rating_after is null
            order by s.match_id
            limit 1`,
        values: [guestId],
    });
    const row = rows[0];
    if (!row) return null;
    const rating = maybeNum(row, "ghost_rating");
    if (rating === null) return null;
    return {
        matchId: text(row, "match_id"),
        seat: num(row, "seat"),
        result: num(row, "result"),
        ghostRating: rating,
        ghostDeviation: maybeNum(row, "ghost_deviation") ?? 350,
        endedAt: time(row, "ended_at"),
    };
}

/**
 * Moves a guest's rows to an account and deletes the guest, in one transaction. The account's
 * player row is made from the guest's if the sign-up hasn't written it yet. Rows the account
 * already has for the same key (a daily, a streak day, a mode's rating) win over the guest's.
 *
 * `firstDuel` is given only when the account is new: the first duel then becomes its first
 * rated Sprint game. Signing in to an existing account brings XP and practice over but leaves
 * that account's rating alone, which the guard on `ratings` also makes sure of.
 */
export function mergeGuest(guestId: string, accountId: string, firstDuel?: FirstDuel): Statement[] {
    const ids = [guestId, accountId];
    const move = (table: string, column = "player_id", keep = ""): Statement => ({
        text: `update ${table} set ${column} = $2 where ${column} = $1${keep}`,
        values: ids,
    });
    const statements: Statement[] = [
        {
            text: `select expect(exists (
                    select 1 from players where id = $1 and signed_up_at is null
                ) and $1 <> $2, 'not a guest')`,
            values: ids,
        },
        {
            text: `insert into players (id, timezone, settings, created_at)
                select $2::uuid, timezone, settings, created_at from players where id = $1
                on conflict (id) do nothing`,
            values: ids,
        },
    ];
    if (firstDuel) {
        const unrated = (account: string) =>
            `not exists (select 1 from ratings where player_id = ${account} and mode = 'sprint')`;
        statements.push(
            {
                text: `update seats set rating = $5, deviation = $6, rating_after = $7,
                        deviation_after = $8, volatility_after = $9
                    where match_id = $3 and seat = $4 and player_id in ($1, $2)
                        and rating_after is null and ${unrated("$2")}`,
                values: [
                    guestId,
                    accountId,
                    firstDuel.matchId,
                    firstDuel.seat,
                    firstDuel.rating,
                    firstDuel.deviation,
                    firstDuel.ratingAfter,
                    firstDuel.deviationAfter,
                    firstDuel.volatilityAfter,
                ],
            },
            {
                text: `update matches set rated = true
                    where id = $2 and mode = 'sprint' and kind = 'ghost' and ${unrated("$1")}`,
                values: [accountId, firstDuel.matchId],
            },
            {
                text: `insert into ratings (player_id, mode, rating, deviation, volatility, played_at)
                    select $2::uuid, 'sprint'::mode, $4::real, $5::real, $6::real, $7::timestamptz
                    where exists (
                        select 1 from seats where match_id = $3 and player_id in ($1, $2)
                            and rating_after is not null
                    )
                    on conflict do nothing`,
                values: [
                    guestId,
                    accountId,
                    firstDuel.matchId,
                    firstDuel.ratingAfter,
                    firstDuel.deviationAfter,
                    firstDuel.volatilityAfter,
                    firstDuel.endedAt,
                ],
            },
        );
    }
    const unless = (table: string, key: string) =>
        ` and not exists (select 1 from ${table} t where t.player_id = $2 and t.${key} = ${table}.${key})`;
    statements.push(
        move("seats"),
        move("drills"),
        move("devices"),
        move("purchases"),
        move("pushes"),
        move("sanctions"),
        move("plays", "player_id", unless("plays", "day")),
        move("days", "player_id", unless("days", "day")),
        move("ratings", "player_id", unless("ratings", "mode")),
        move("reports", "reporter_id"),
        move("reports", "subject_id"),
        // Bounded by the guest's creation (with a day for device clocks) so only recent
        // partitions are scanned.
        {
            text: `update events set player_id = $2 where player_id = $1
                and at >= (select created_at - interval '1 day' from players where id = $1)`,
            values: ids,
        },
        { text: "delete from players where id = $1 and signed_up_at is null", values: [guestId] },
    );
    return statements;
}

/** Deactivates an account at once; the rows go after 30 days unless the player signs back in. */
export function requestDeletion(playerId: string, at: string): Statement {
    return {
        text: "update players set deleted_at = $2 where id = $1 and deleted_at is null",
        values: [playerId, at],
    };
}

export function cancelDeletion(playerId: string): Statement {
    return { text: "update players set deleted_at = null where id = $1", values: [playerId] };
}

/** Accounts whose 30 days have passed, for the nightly job (which also removes the Neon user). */
export async function dueDeletions(db: Driver, now: string, limit = 500): Promise<string[]> {
    const { rows } = await db.query({
        text: `select id from players
            where deleted_at is not null and deleted_at <= $1::timestamptz - make_interval(days => $2)
            order by deleted_at limit $3`,
        values: [now, DELETION_DAYS, limit],
    });
    return rows.map((row) => text(row, "id"));
}

/**
 * Deletes players and everything they own. Their seats stay, with no player, so opponents'
 * history shows "Deleted player"; their analytics events lose the player id.
 */
export function deletePlayers(ids: readonly string[]): Statement[] {
    return [
        {
            text: "update events set player_id = null where player_id = any($1::uuid[])",
            values: [ids],
        },
        { text: "delete from players where id = any($1::uuid[])", values: [ids] },
    ];
}

// Neon Auth keeps its users and linked accounts in the `neon_auth` schema of the same database.
// Local Postgres and the test databases don't have it, so every query here checks first.

/** Whether this database holds Neon Auth's schema, which only a Neon branch does. */
export async function hasNeonAuth(db: Driver): Promise<boolean> {
    const { rows } = await db.query({
        text: `select to_regclass('neon_auth."user"') is not null as present`,
    });
    return rows[0]?.present === true;
}

/**
 * The columns of `neon_auth.account` Rally reads. Neon doesn't document the table, and Better
 * Auth's adapters name columns either in camel case or in snake case, so the names are read from
 * the catalogue rather than assumed. `pnpm spike:neon` reports which the branch uses.
 */
export type NeonAccountColumns = { user: string; provider: string; refresh: string };

const COLUMN_CHOICES = {
    user: ["userId", "user_id"],
    provider: ["providerId", "provider_id"],
    refresh: ["refreshToken", "refresh_token"],
} as const;

export async function neonAccountColumns(db: Driver): Promise<NeonAccountColumns | null> {
    const { rows } = await db.query({
        text: `select column_name from information_schema.columns
            where table_schema = 'neon_auth' and table_name = 'account'`,
    });
    const present = new Set(rows.map((row) => text(row, "column_name")));
    const pick = (choices: readonly string[]) => choices.find((name) => present.has(name));
    const user = pick(COLUMN_CHOICES.user);
    const provider = pick(COLUMN_CHOICES.provider);
    const refresh = pick(COLUMN_CHOICES.refresh);
    return user && provider && refresh ? { user, provider, refresh } : null;
}

/**
 * Apple refresh tokens Neon Auth stored when the player signed in with Apple by redirect, for
 * revoking at deletion. Empty where there is no Neon Auth schema.
 */
export async function neonAppleTokens(db: Driver, playerId: string): Promise<string[]> {
    const c = await neonAccountColumns(db);
    if (!c) return [];
    const { rows } = await db.query({
        text: `select "${c.refresh}" as token from neon_auth.account
            where "${c.user}"::text = $1 and "${c.provider}" = 'apple' and "${c.refresh}" is not null`,
        values: [playerId],
    });
    return rows.map((row) => text(row, "token"));
}

/** Neon Auth's sign-in methods for a player, from its account rows. Empty without the schema. */
export async function neonMethods(db: Driver, playerId: string): Promise<string[]> {
    const c = await neonAccountColumns(db);
    if (!c) return [];
    const { rows } = await db.query({
        text: `select distinct "${c.provider}" as provider from neon_auth.account
            where "${c.user}"::text = $1`,
        values: [playerId],
    });
    return rows.map((row) => text(row, "provider"));
}

/**
 * Removes a Neon Auth user directly, which the nightly deletion uses because it has no fresh
 * session for Neon's delete-user. Returns false where there is no Neon Auth schema.
 */
export async function deleteNeonUser(db: Driver, playerId: string): Promise<boolean> {
    if (!(await hasNeonAuth(db))) return false;
    await db.query({
        text: `delete from neon_auth."user" where id::text = $1`,
        values: [playerId],
    });
    return true;
}

/** Email addresses from `neon_auth."user"` for some players; empty without Neon Auth's schema. */
export async function neonEmails(
    db: Driver,
    playerIds: readonly string[],
): Promise<Map<string, string>> {
    if (playerIds.length === 0 || !(await hasNeonAuth(db))) return new Map();
    const { rows } = await db.query({
        text: `select id::text as id, email::text as email from neon_auth."user"
            where id::text = any($1::text[]) and email is not null`,
        values: [playerIds],
    });
    return new Map(rows.map((row) => [text(row, "id"), text(row, "email")]));
}

/** The player id for an email address in `neon_auth."user"`, if Neon Auth knows it. */
export async function neonUserByEmail(db: Driver, email: string): Promise<string | null> {
    if (!(await hasNeonAuth(db))) return null;
    const { rows } = await db.query({
        text: `select id::text as id from neon_auth."user" where lower(email) = lower($1) limit 1`,
        values: [email],
    });
    return rows[0] ? text(rows[0], "id") : null;
}

// Data export (product.md 5.1): everything Rally keeps about a player, as one JSON document.

/** The player's own rows, by table, each as Postgres writes it to JSON. */
const OWNED = [
    "names",
    "ratings",
    "plays",
    "drills",
    "days",
    "members",
    "blocks",
    "purchases",
    "pushes",
    "sanctions",
] as const;

const list = (from: string) => `coalesce((select jsonb_agg(to_jsonb(t)) from ${from}), '[]')`;

/**
 * The player's data export: the account, usernames, devices (without the push token), ratings,
 * dailies, drills, streak days, leagues, friends, blocks, purchases, notifications, fair-play
 * decisions, the reports they filed, their analytics events and every duel they played with
 * their own answers. Opponents appear only as their seat in each duel. Null when there's no such
 * player.
 */
export async function exportData(db: Driver, playerId: string): Promise<unknown> {
    const owned = OWNED.map((table) => `'${table}', ${list(`${table} t where t.player_id = $1`)}`);
    const { rows } = await db.query({
        text: `select jsonb_build_object(
            'player', (select to_jsonb(p) from players p where p.id = $1),
            'devices', ${list("(select d.id, d.platform, d.version, d.seen_at from devices d where d.player_id = $1) t")},
            'friends', ${list("friends t where t.a = $1 or t.b = $1")},
            'reports', ${list("(select r.id, r.subject_id, r.match_id, r.reason, r.note, r.at, r.closed_at from reports r where r.reporter_id = $1) t")},
            'events', ${list("events t where t.player_id = $1")},
            'matches', ${list(`(
                select m.*, s.seat as your_seat, s.result as your_result,
                    (select jsonb_agg(to_jsonb(a) order by a.idx) from answers a
                        where a.match_id = s.match_id and a.seat = s.seat) as your_answers
                from seats s join matches m on m.id = s.match_id
                where s.player_id = $1 order by m.started_at) t`)},
            ${owned.join(",\n            ")}
        ) as data
        where exists (select 1 from players where id = $1)`,
        values: [playerId],
    });
    return rows[0]?.data ?? null;
}
