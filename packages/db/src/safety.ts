// Reports, sanctions (holds, warnings, renames, restrictions and bans), staff and the audit log.
import type { Driver, Statement } from "./driver.ts";
import { bool, maybeText, maybeTime, text, time, type Row } from "./rows.ts";

export type Reason = "cheating" | "username" | "harassment" | "other";

export function fileReport(input: {
    reporterId: string;
    subjectId: string;
    matchId: string | null;
    reason: Reason;
    note: string | null;
    at: string;
}): Statement {
    return {
        text: `insert into reports (reporter_id, subject_id, match_id, reason, note, at)
            values ($1, $2, $3, $4, $5, $6)`,
        values: [
            input.reporterId,
            input.subjectId,
            input.matchId,
            input.reason,
            input.note,
            input.at,
        ],
    };
}

export type Report = {
    id: string;
    reporterId: string;
    subjectId: string;
    subject: string | null;
    matchId: string | null;
    reason: Reason;
    note: string | null;
    at: string;
};

/** Open reports, oldest first: the report queue. */
export async function openReports(db: Driver, limit = 100): Promise<Report[]> {
    const { rows } = await db.query({
        text: `select r.id, r.reporter_id, r.subject_id, p.username::text as subject, r.match_id,
                r.reason, r.note, r.at
            from reports r join players p on p.id = r.subject_id
            where r.closed_at is null order by r.at limit $1`,
        values: [limit],
    });
    return rows.map((row) => ({
        id: text(row, "id"),
        reporterId: text(row, "reporter_id"),
        subjectId: text(row, "subject_id"),
        subject: maybeText(row, "subject"),
        matchId: maybeText(row, "match_id"),
        reason: text(row, "reason") as Reason,
        note: maybeText(row, "note"),
        at: time(row, "at"),
    }));
}

export function closeReport(id: string, staff: string, outcome: string, at: string): Statement {
    return {
        text: `update reports set closed_at = $4, outcome = $3, staff = $2
            where id = $1 and closed_at is null`,
        values: [id, staff, outcome, at],
    };
}

export type SanctionType = "hold" | "warn" | "rename" | "restrict" | "ban";

export type Sanction = {
    id: string;
    playerId: string;
    type: SanctionType;
    startsAt: string;
    endsAt: string | null;
    reason: string;
    staff: string | null;
};

function sanction(row: Row): Sanction {
    return {
        id: text(row, "id"),
        playerId: text(row, "player_id"),
        type: text(row, "type") as SanctionType,
        startsAt: time(row, "starts_at"),
        endsAt: maybeTime(row, "ends_at"),
        reason: text(row, "reason"),
        staff: maybeText(row, "staff"),
    };
}

/** Adds a sanction. `staff` is null when the system adds it (the nightly hold job). */
export function addSanction(
    input: Omit<Sanction, "id" | "staff"> & { staff: string | null },
): Statement {
    return {
        text: `insert into sanctions (player_id, type, starts_at, ends_at, reason, staff)
            values ($1, $2, $3, $4, $5, $6)`,
        values: [
            input.playerId,
            input.type,
            input.startsAt,
            input.endsAt,
            input.reason,
            input.staff,
        ],
    };
}

/**
 * Adds a system hold for a match unless that match already added one, so a retried result write
 * never holds a player twice for the same match.
 */
export function holdForMatch(
    playerId: string,
    matchId: string,
    reason: string,
    at: string,
): Statement {
    return {
        text: `insert into sanctions (player_id, type, starts_at, ends_at, reason, staff)
            select $1, 'hold', $2, null, $3, null
            where not exists (
                select 1 from sanctions where player_id = $1 and type = 'hold' and reason = $3
            )`,
        values: [playerId, at, `${reason} (match ${matchId})`],
    };
}

/** Ends a sanction that is still running, such as clearing a hold. */
export function endSanction(id: string, at: string): Statement {
    return {
        text: "update sanctions set ends_at = $2 where id = $1 and (ends_at is null or ends_at > $2)",
        values: [id, at],
    };
}

export async function sanctionsFor(db: Driver, playerId: string): Promise<Sanction[]> {
    const { rows } = await db.query({
        text: `select id, player_id, type, starts_at, ends_at, reason, staff::text as staff
            from sanctions where player_id = $1 order by starts_at desc`,
        values: [playerId],
    });
    return rows.map(sanction);
}

/** The fair-play review queue: holds that haven't ended, oldest first. */
export async function holdQueue(db: Driver, limit = 100): Promise<Sanction[]> {
    const { rows } = await db.query({
        text: `select id, player_id, type, starts_at, ends_at, reason, staff::text as staff
            from sanctions
            where type = 'hold' and starts_at <= now() and (ends_at is null or ends_at > now())
            order by starts_at limit $1`,
        values: [limit],
    });
    return rows.map(sanction);
}

export type Standing = { held: boolean; banned: boolean; restricted: boolean };

/** Hold, ban and restriction state for some players, from the `holds` view. */
export async function standings(
    db: Driver,
    playerIds: readonly string[],
): Promise<Map<string, Standing>> {
    const { rows } = await db.query({
        text: `select player_id, held, banned, restricted from holds
            where player_id = any($1::uuid[])`,
        values: [playerIds],
    });
    const found = new Map<string, Standing>(
        rows.map((row) => [
            text(row, "player_id"),
            {
                held: bool(row, "held"),
                banned: bool(row, "banned"),
                restricted: bool(row, "restricted"),
            },
        ]),
    );
    for (const id of playerIds) {
        if (!found.has(id)) found.set(id, { held: false, banned: false, restricted: false });
    }
    return found;
}

/**
 * Recent per-match suspicion of players with no running hold or ban, newest first, for the
 * nightly job that sums them into holds.
 */
export async function recentSuspicion(
    db: Driver,
    since: string,
): Promise<{ playerId: string; scores: number[] }[]> {
    const { rows } = await db.query({
        text: `select s.player_id, array_agg(s.suspicion order by s.match_id desc) as scores
            from seats s
            where s.match_id >= uuidv7_floor($1) and s.player_id is not null
                and s.suspicion is not null
                and not exists (
                    select 1 from holds h where h.player_id = s.player_id and (h.held or h.banned)
                )
            group by s.player_id`,
        values: [since],
    });
    return rows.map((row) => ({
        playerId: text(row, "player_id"),
        scores: (row.scores as unknown[]).map(Number),
    }));
}

export type Role = "support" | "moderator" | "reviewer" | "admin";

export async function staffRole(db: Driver, email: string): Promise<Role | null> {
    const { rows } = await db.query({
        text: "select role from staff where email = $1",
        values: [email],
    });
    return rows[0] ? (text(rows[0], "role") as Role) : null;
}

export function saveStaff(email: string, role: Role): Statement {
    return {
        text: `insert into staff (email, role) values ($1, $2)
            on conflict (email) do update set role = excluded.role`,
        values: [email, role],
    };
}

export function removeStaff(email: string): Statement {
    return { text: "delete from staff where email = $1", values: [email] };
}

/** Every staff action is written in the same batch as the change it records. */
export function audit(input: {
    staff: string;
    action: string;
    target: string;
    reason: string;
    data?: Record<string, unknown>;
    at: string;
}): Statement {
    return {
        text: `insert into audits (staff, action, target, reason, data, at)
            values ($1, $2, $3, $4, $5, $6)`,
        values: [
            input.staff,
            input.action,
            input.target,
            input.reason,
            JSON.stringify(input.data ?? {}),
            input.at,
        ],
    };
}

export async function auditsFor(
    db: Driver,
    target: string,
): Promise<{ staff: string; action: string; reason: string; data: unknown; at: string }[]> {
    const { rows } = await db.query({
        text: `select staff::text as staff, action, reason, data, at from audits
            where target = $1 order by at desc`,
        values: [target],
    });
    return rows.map((row) => ({
        staff: text(row, "staff"),
        action: text(row, "action"),
        reason: text(row, "reason"),
        data: row.data,
        at: time(row, "at"),
    }));
}

/** Audit actions the admin's Config page writes; the newest of each is in force. */
export const CONFIG_ACTIONS = ["config.maintenance", "config.min_protocol"] as const;

export type LiveConfig = {
    maintenance: { until: string | null; message: string | null } | null;
    minProtocol: number | null;
};

/**
 * Maintenance and the minimum protocol, from the newest config audit of each kind. Maintenance
 * data is `{ on, until, message }`; the minimum protocol's is `{ version }`.
 */
export async function liveConfig(db: Driver): Promise<LiveConfig> {
    const { rows } = await db.query({
        text: `select distinct on (action) action, data from audits
            where target = 'config' and action = any($1::text[])
            order by action, at desc`,
        values: [CONFIG_ACTIONS],
    });
    const config: LiveConfig = { maintenance: null, minProtocol: null };
    for (const row of rows) {
        const data = (row.data ?? {}) as Record<string, unknown>;
        if (row.action === "config.maintenance" && data.on === true) {
            config.maintenance = {
                until: typeof data.until === "string" ? data.until : null,
                message: typeof data.message === "string" ? data.message : null,
            };
        }
        if (row.action === "config.min_protocol" && typeof data.version === "number") {
            config.minProtocol = data.version;
        }
    }
    return config;
}
