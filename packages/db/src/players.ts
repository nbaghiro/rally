// Players, usernames and the names they've left, and devices.
import type { Driver, Statement } from "./driver.ts";
import { json, maybeText, maybeTime, text, time, type Row } from "./rows.ts";

/** An old username is held this long before anyone else can take it, and a player can change
 * their username once in this period. */
export const NAME_HOLD_DAYS = 30;

export type Player = {
    id: string;
    username: string | null;
    born: string | null;
    country: string | null;
    timezone: string;
    settings: Record<string, unknown>;
    createdAt: string;
    signedUpAt: string | null;
    deletedAt: string | null;
};

const COLUMNS = `id, username::text as username, born::text as born, country, timezone, settings,
    created_at, signed_up_at, deleted_at`;

function player(row: Row): Player {
    return {
        id: text(row, "id"),
        username: maybeText(row, "username"),
        born: maybeText(row, "born"),
        country: maybeText(row, "country"),
        timezone: text(row, "timezone"),
        settings: json<Record<string, unknown>>(row, "settings"),
        createdAt: time(row, "created_at"),
        signedUpAt: maybeTime(row, "signed_up_at"),
        deletedAt: maybeTime(row, "deleted_at"),
    };
}

export function isGuest(p: Pick<Player, "signedUpAt">): boolean {
    return p.signedUpAt === null;
}

export async function playerById(db: Driver, id: string): Promise<Player | null> {
    const { rows } = await db.query({
        text: `select ${COLUMNS} from players where id = $1`,
        values: [id],
    });
    return rows[0] ? player(rows[0]) : null;
}

export async function playerByUsername(db: Driver, username: string): Promise<Player | null> {
    const { rows } = await db.query({
        text: `select ${COLUMNS} from players where username = $1 and deleted_at is null`,
        values: [username],
    });
    return rows[0] ? player(rows[0]) : null;
}

/** A guest: a player row with no username and no sign-up time. */
export function createGuest(input: {
    id: string;
    timezone: string;
    settings?: Record<string, unknown>;
}): Statement {
    return {
        text: `insert into players (id, timezone, settings) values ($1, $2, $3)
            on conflict (id) do nothing`,
        values: [input.id, input.timezone, JSON.stringify(input.settings ?? {})],
    };
}

/**
 * Creates the account's player row, or completes it if a sign-in made one first. `id` is Neon
 * Auth's user id. A player who signs back in during the 30 days after asking for deletion keeps
 * their account, so `deleted_at` is cleared.
 */
export function signUp(input: {
    id: string;
    username: string;
    born: string;
    country: string | null;
    timezone: string;
    at: string;
}): Statement {
    return {
        text: `insert into players (id, username, born, country, timezone, created_at, signed_up_at)
            values ($1, $2, $3, $4, $5, $6, $6)
            on conflict (id) do update set
                username = coalesce(players.username, excluded.username),
                born = coalesce(players.born, excluded.born),
                country = coalesce(players.country, excluded.country),
                signed_up_at = coalesce(players.signed_up_at, excluded.signed_up_at),
                deleted_at = null`,
        values: [input.id, input.username, input.born, input.country, input.timezone, input.at],
    };
}

/**
 * Stops the batch when another player left this name in the last 30 days, or holds it now, so a
 * sign-up or rename that races another still can't take it.
 */
export function expectNameFree(playerId: string, username: string, at: string): Statement {
    return {
        text: `select expect(not exists (
                select 1 from names where username = $2 and player_id <> $1
                    and released_at > $3::timestamptz - make_interval(days => $4)
            ) and not exists (
                select 1 from players where username = $2 and id <> $1
            ), 'username held')`,
        values: [playerId, username, at, NAME_HOLD_DAYS],
    };
}

/** Whether a username can be taken: nobody has it, and nobody else left it in the last 30 days. */
export async function usernameFree(
    db: Driver,
    username: string,
    playerId: string,
    now: string,
): Promise<boolean> {
    return (await usernameState(db, username, playerId, now)) === "free";
}

/** Whether a name is free, taken by a player now, or held after someone left it. */
export async function usernameState(
    db: Driver,
    username: string,
    playerId: string,
    now: string,
): Promise<"free" | "taken" | "held"> {
    const { rows } = await db.query({
        text: `select 'taken' as state from players where username = $1 and id <> $2
            union all
            select 'held' from names where username = $1 and player_id <> $2
                and released_at > $3::timestamptz - make_interval(days => $4)
            limit 1`,
        values: [username, playerId, now, NAME_HOLD_DAYS],
    });
    return rows[0] ? (text(rows[0], "state") as "taken" | "held") : "free";
}

/** Which of these names nobody has or holds, in the order given. */
export async function freeUsernames(
    db: Driver,
    names: readonly string[],
    playerId: string,
    now: string,
): Promise<string[]> {
    if (names.length === 0) return [];
    const { rows } = await db.query({
        text: `select n.name from unnest($1::citext[]) with ordinality as n(name, i)
            where not exists (select 1 from players where username = n.name and id <> $2)
                and not exists (
                    select 1 from names where username = n.name and player_id <> $2
                        and released_at > $3::timestamptz - make_interval(days => $4)
                )
            order by n.i`,
        values: [names, playerId, now, NAME_HOLD_DAYS],
    });
    return rows.map((row) => text(row, "name"));
}

/**
 * When the player may next change their username, or null if they may now. A forced rename
 * doesn't count, so the player can pick a name of their own straight away.
 */
export async function nextUsernameChange(
    db: Driver,
    playerId: string,
    now: string,
): Promise<string | null> {
    const { rows } = await db.query({
        text: `select max(released_at) + make_interval(days => $3) as next from names n
            where player_id = $1
                and not exists (
                    select 1 from sanctions s where s.player_id = n.player_id
                        and s.type = 'rename' and s.starts_at = n.released_at
                )
            having max(released_at) + make_interval(days => $3) > $2`,
        values: [playerId, now, NAME_HOLD_DAYS],
    });
    return rows[0] ? time(rows[0], "next") : null;
}

/**
 * Renames a player: the old name goes into `names`, where it is held for 30 days. Guarded so a
 * taken or held name rolls the batch back, even if two renames race.
 */
export function rename(playerId: string, username: string, at: string): Statement[] {
    return [
        expectNameFree(playerId, username, at),
        {
            text: `insert into names (username, player_id, released_at)
                select username, id, $2::timestamptz from players where id = $1 and username is not null
                on conflict do nothing`,
            values: [playerId, at],
        },
        { text: "update players set username = $2 where id = $1", values: [playerId, username] },
    ];
}

export function setSettings(playerId: string, settings: Record<string, unknown>): Statement {
    return {
        text: "update players set settings = $2 where id = $1",
        values: [playerId, JSON.stringify(settings)],
    };
}

export function setTimezone(playerId: string, timezone: string): Statement {
    return { text: "update players set timezone = $2 where id = $1", values: [playerId, timezone] };
}

export function setCountry(playerId: string, country: string | null): Statement {
    return { text: "update players set country = $2 where id = $1", values: [playerId, country] };
}

export type Device = {
    id: string;
    playerId: string;
    platform: "ios" | "android" | "web";
    pushToken: string | null;
    version: string;
    integrity: string | null;
    seenAt: string;
};

/** Registers an install or refreshes it. An install that changes hands moves to the new player. */
export function saveDevice(device: Omit<Device, "seenAt"> & { seenAt?: string }): Statement {
    return {
        text: `insert into devices (id, player_id, platform, push_token, version, integrity, seen_at)
            values ($1, $2, $3, $4, $5, $6, coalesce($7::timestamptz, now()))
            on conflict (id) do update set
                player_id = excluded.player_id,
                platform = excluded.platform,
                push_token = excluded.push_token,
                version = excluded.version,
                integrity = coalesce(excluded.integrity, devices.integrity),
                seen_at = excluded.seen_at`,
        values: [
            device.id,
            device.playerId,
            device.platform,
            device.pushToken,
            device.version,
            device.integrity,
            device.seenAt ?? null,
        ],
    };
}

export async function devicesFor(db: Driver, playerId: string): Promise<Device[]> {
    const { rows } = await db.query({
        text: `select id, player_id, platform, push_token, version, integrity, seen_at
            from devices where player_id = $1 order by seen_at desc`,
        values: [playerId],
    });
    return rows.map((row) => ({
        id: text(row, "id"),
        playerId: text(row, "player_id"),
        platform: text(row, "platform") as Device["platform"],
        pushToken: maybeText(row, "push_token"),
        version: text(row, "version"),
        integrity: maybeText(row, "integrity"),
        seenAt: time(row, "seen_at"),
    }));
}

/** Forgets a push token Expo says is no longer registered. */
export function clearPushToken(deviceId: string): Statement {
    return { text: "update devices set push_token = null where id = $1", values: [deviceId] };
}
