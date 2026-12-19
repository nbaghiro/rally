// Reports, appeals, sanctions (holds, warnings, renames, restrictions and bans), staff, the audit
// log and the live config the admin writes into it.
import type { Driver, Statement } from "./driver.ts";
import { bool, maybeNum, maybeText, maybeTime, num, text, time, type Row } from "./rows.ts";

export type Reason = "cheating" | "username" | "harassment" | "other";

export function fileReport(input: {
    id?: string;
    reporterId: string;
    subjectId: string;
    matchId: string | null;
    reason: Reason;
    note: string | null;
    at: string;
}): Statement {
    return {
        text: `insert into reports (id, reporter_id, subject_id, match_id, reason, note, at)
            values (coalesce($7::uuid, gen_random_uuid()), $1, $2, $3, $4, $5, $6)`,
        values: [
            input.reporterId,
            input.subjectId,
            input.matchId,
            input.reason,
            input.note,
            input.at,
            input.id ?? null,
        ],
    };
}

/** Reports a player filed since a time, for the ten-a-day limit. Appeals don't count. */
export async function reportsSince(db: Driver, reporterId: string, since: string): Promise<number> {
    const { rows } = await db.query({
        text: `select count(*)::integer as filed from reports
            where reporter_id = $1 and subject_id <> $1 and at >= $2`,
        values: [reporterId, since],
    });
    return rows[0] ? num(rows[0], "filed") : 0;
}

/** The player's open report about the same person for the same reason, if there is one. */
export async function openReportBy(
    db: Driver,
    reporterId: string,
    subjectId: string,
    reason: Reason,
): Promise<string | null> {
    const { rows } = await db.query({
        text: `select id from reports where reporter_id = $1 and subject_id = $2 and reason = $3
                and closed_at is null limit 1`,
        values: [reporterId, subjectId, reason],
    });
    return rows[0] ? text(rows[0], "id") : null;
}

/** How many of the reporter's closed reports were upheld. */
export async function upheldBy(db: Driver, reporterId: string): Promise<number> {
    const { rows } = await db.query({
        text: `select count(*)::integer as upheld from reports
            where reporter_id = $1 and subject_id <> $1 and outcome = 'upheld'`,
        values: [reporterId],
    });
    return rows[0] ? num(rows[0], "upheld") : 0;
}

/** Distinct people with an open cheating report about a player in the last 30 days. */
export async function cheatingReporters(db: Driver, subjectId: string, now: string) {
    const { rows } = await db.query({
        text: `select count(distinct reporter_id)::integer as reporters from reports
            where subject_id = $1 and reporter_id <> $1 and reason = 'cheating'
                and closed_at is null and at > $2::timestamptz - interval '30 days'`,
        values: [subjectId, now],
    });
    return rows[0] ? num(rows[0], "reporters") : 0;
}

export type Report = {
    id: string;
    reporterId: string;
    reporter: string | null;
    subjectId: string;
    subject: string | null;
    matchId: string | null;
    reason: Reason;
    note: string | null;
    at: string;
    closedAt: string | null;
    outcome: string | null;
    /** Who closed it, or who it's assigned to while open. */
    staff: string | null;
    assigned: string | null;
    /** The reporter's upheld reports, which sort the queue. */
    upheld: number;
    /** The decision an appeal is about: a sanction or audit id. Null for an ordinary report. */
    appeal: string | null;
};

// Staff take a report or a hold with an audit entry; the newest one for a target is in force.
const ASSIGNED = `
    select distinct on (target) target, data ->> 'to' as to_staff
    from audits where action = 'assign' order by target, at desc`;

const REPORT = `
    with assigned as (${ASSIGNED}),
    upheld as (
        select reporter_id, count(*)::integer as upheld from reports
        where outcome = 'upheld' and subject_id <> reporter_id group by reporter_id
    )
    select r.id, r.reporter_id, rp.username::text as reporter, r.subject_id,
        sp.username::text as subject, r.match_id, r.reason, r.note, r.at, r.closed_at, r.outcome,
        r.staff::text as staff, a.to_staff as assigned, coalesce(u.upheld, 0) as upheld
    from reports r
    join players rp on rp.id = r.reporter_id
    join players sp on sp.id = r.subject_id
    left join assigned a on a.target = r.id::text
    left join upheld u on u.reporter_id = r.reporter_id`;

/** An appeal is a report the player files about their own account, naming the decision. */
const APPEAL_NOTE = /^Appeal \(([0-9a-f-]{36})\): /;

export function appealNote(decision: string, note: string): string {
    return `Appeal (${decision}): ${note}`;
}

/** The player's own words in an appeal, without the decision it names. */
export function appealText(note: string): string {
    return note.replace(APPEAL_NOTE, "");
}

function report(row: Row): Report {
    const note = maybeText(row, "note");
    const self = text(row, "reporter_id") === text(row, "subject_id");
    return {
        id: text(row, "id"),
        reporterId: text(row, "reporter_id"),
        reporter: maybeText(row, "reporter"),
        subjectId: text(row, "subject_id"),
        subject: maybeText(row, "subject"),
        matchId: maybeText(row, "match_id"),
        reason: text(row, "reason") as Reason,
        note,
        at: time(row, "at"),
        closedAt: maybeTime(row, "closed_at"),
        outcome: maybeText(row, "outcome"),
        staff: maybeText(row, "staff"),
        assigned: maybeText(row, "assigned"),
        upheld: num(row, "upheld"),
        appeal: self ? (APPEAL_NOTE.exec(note ?? "")?.[1] ?? null) : null,
    };
}

/** Open reports, oldest first: the report queue as the seed and older callers read it. */
export async function openReports(db: Driver, limit = 100): Promise<Report[]> {
    return reportQueue(db, { status: "open", limit });
}

/**
 * The report queue. Open reports put reporters with upheld reports first, then the oldest.
 * Cheating reports about a player who is already on hold belong to that fair-play case, so they
 * leave this queue until the hold is decided.
 */
export async function reportQueue(
    db: Driver,
    options: { status: "open" | "mine" | "closed"; staff?: string; limit?: number },
): Promise<Report[]> {
    const where =
        options.status === "closed"
            ? "r.closed_at is not null order by r.closed_at desc"
            : `r.closed_at is null
                and ($2::text is null or a.to_staff = $2)
                and not (r.reason = 'cheating' and exists (
                    select 1 from holds h where h.player_id = r.subject_id and h.held
                ))
            order by coalesce(u.upheld, 0) desc, r.at`;
    const { rows } = await db.query({
        text: `${REPORT} where ${where} limit $1`,
        values:
            options.status === "closed"
                ? [options.limit ?? 100]
                : [options.limit ?? 100, options.status === "mine" ? (options.staff ?? "") : null],
    });
    return rows.map(report);
}

export async function reportById(db: Driver, id: string): Promise<Report | null> {
    const { rows } = await db.query({ text: `${REPORT} where r.id = $1`, values: [id] });
    return rows[0] ? report(rows[0]) : null;
}

/** Reports about a player and reports they filed, newest first. */
export async function reportsAround(
    db: Driver,
    playerId: string,
): Promise<{ about: Report[]; filed: Report[] }> {
    const { rows } = await db.query({
        text: `${REPORT} where r.subject_id = $1 or r.reporter_id = $1 order by r.at desc limit 200`,
        values: [playerId],
    });
    const all = rows.map(report);
    return {
        about: all.filter((r) => r.subjectId === playerId),
        filed: all.filter((r) => r.reporterId === playerId && r.subjectId !== playerId),
    };
}

export function closeReport(id: string, staff: string, outcome: string, at: string): Statement {
    return {
        text: `update reports set closed_at = $4, outcome = $3, staff = $2
            where id = $1 and closed_at is null`,
        values: [id, staff, outcome, at],
    };
}

/** Closes the open cheating reports about a player when their fair-play case is decided. */
export function closeCheatingReports(
    subjectId: string,
    staff: string,
    outcome: "upheld" | "dismissed",
    at: string,
): Statement {
    return {
        text: `update reports set closed_at = $4, outcome = $3, staff = $2
            where subject_id = $1 and reporter_id <> $1 and reason = 'cheating'
                and closed_at is null`,
        values: [subjectId, staff, outcome, at],
    };
}

/** Who filed the open cheating reports about a player, for the report-outcome push. */
export async function cheatingReportersOf(db: Driver, subjectId: string): Promise<string[]> {
    const { rows } = await db.query({
        text: `select distinct reporter_id from reports
            where subject_id = $1 and reporter_id <> $1 and reason = 'cheating'
                and closed_at is null`,
        values: [subjectId],
    });
    return rows.map((row) => text(row, "reporter_id"));
}

/** Takes a report or hold for `to`, or hands it back with `to` null. */
export function assign(input: {
    staff: string;
    target: string;
    to: string | null;
    at: string;
}): Statement {
    return audit({
        staff: input.staff,
        action: "assign",
        target: input.target,
        reason: input.to ? "Taken for review" : "Handed back",
        data: { to: input.to },
        at: input.at,
    });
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
    input: Omit<Sanction, "id" | "staff"> & { staff: string | null; id?: string },
): Statement {
    return {
        text: `insert into sanctions (id, player_id, type, starts_at, ends_at, reason, staff)
            values (coalesce($7::uuid, gen_random_uuid()), $1, $2, $3, $4, $5, $6)`,
        values: [
            input.playerId,
            input.type,
            input.startsAt,
            input.endsAt,
            input.reason,
            input.staff,
            input.id ?? null,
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

/** Opens a hold unless one is running: a cheating report adding to a fair-play case. */
export function holdUnlessHeld(playerId: string, reason: string, at: string): Statement {
    return {
        text: `insert into sanctions (player_id, type, starts_at, ends_at, reason, staff)
            select $1, 'hold', $2, null, $3, null
            where not exists (
                select 1 from sanctions where player_id = $1 and type = 'hold'
                    and starts_at <= $2 and (ends_at is null or ends_at > $2)
            )`,
        values: [playerId, at, reason],
    };
}

/** Ends a sanction that is still running, such as clearing a hold. */
export function endSanction(id: string, at: string): Statement {
    return {
        text: "update sanctions set ends_at = $2 where id = $1 and (ends_at is null or ends_at > $2)",
        values: [id, at],
    };
}

/** Ends every running sanction of a type for a player: clear, unban, unrestrict. */
export function endSanctions(playerId: string, type: SanctionType, at: string): Statement {
    return {
        text: `update sanctions set ends_at = $3
            where player_id = $1 and type = $2 and starts_at <= $3
                and (ends_at is null or ends_at > $3)`,
        values: [playerId, type, at],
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

export async function sanctionById(db: Driver, id: string): Promise<Sanction | null> {
    const { rows } = await db.query({
        text: `select id, player_id, type, starts_at, ends_at, reason, staff::text as staff
            from sanctions where id = $1`,
        values: [id],
    });
    return rows[0] ? sanction(rows[0]) : null;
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

export type HoldCase = Sanction & {
    username: string | null;
    assigned: string | null;
    /** Summed suspicion above the noise level since `since`. */
    suspicion: number;
    /** Rated matches since the hold started. */
    matches: number;
};

/** Running holds with what a reviewer needs to pick one up, oldest first. */
export async function holdCases(
    db: Driver,
    options: { since: string; noise: number; id?: string; limit?: number },
): Promise<HoldCase[]> {
    const { rows } = await db.query({
        text: `with assigned as (${ASSIGNED})
            select s.id, s.player_id, s.type, s.starts_at, s.ends_at, s.reason,
                s.staff::text as staff, p.username::text as username, a.to_staff as assigned,
                coalesce((
                    select sum(st.suspicion) from seats st
                    where st.player_id = s.player_id and st.match_id >= uuidv7_floor($1)
                        and st.suspicion > $2
                ), 0)::float8 as suspicion,
                (
                    select count(*) from seats st join matches m on m.id = st.match_id
                    where st.player_id = s.player_id and m.rated
                        and st.match_id >= uuidv7_floor(s.starts_at)
                )::integer as matches
            from sanctions s
            join players p on p.id = s.player_id
            left join assigned a on a.target = s.id::text
            where s.type = 'hold' and s.starts_at <= now()
                and (s.ends_at is null or s.ends_at > now())
                and ($4::uuid is null or s.id = $4::uuid)
            order by s.starts_at limit $3`,
        values: [options.since, options.noise, options.limit ?? 200, options.id ?? null],
    });
    return rows.map((row) => ({
        ...sanction(row),
        username: maybeText(row, "username"),
        assigned: maybeText(row, "assigned"),
        suspicion: num(row, "suspicion"),
        matches: num(row, "matches"),
    }));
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
 * nightly job that sums them into holds. Matches from before a hold was cleared are left out, so
 * a reviewed player isn't held again for the same matches.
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
                and not exists (
                    select 1 from sanctions c
                    where c.player_id = s.player_id and c.type = 'hold'
                        and c.ends_at is not null and c.ends_at <= now()
                        and s.match_id < uuidv7_floor(c.ends_at)
                )
            group by s.player_id`,
        values: [since],
    });
    return rows.map((row) => ({
        playerId: text(row, "player_id"),
        scores: (row.scores as unknown[]).map(Number),
    }));
}

// Notices and appeals: what the player is told about decisions on their account.

export type NoticeFact = {
    id: string;
    /** A sanction type, or `rating.reset` and `rating.refund` from the audit log. */
    source: SanctionType | "rating.reset" | "rating.refund";
    at: string;
    endsAt: string | null;
    staff: string;
    mode: string | null;
    points: number | null;
};

/**
 * Decisions a person made about a player, newest first: warnings, renames, restrictions, bans,
 * and rating resets and refunds marked as notices. Holds are never listed.
 */
export async function noticesFor(db: Driver, playerId: string): Promise<NoticeFact[]> {
    const { rows } = await db.query({
        text: `select id::text as id, type::text as source, starts_at as at, ends_at,
                staff::text as staff, null::text as mode, null::float8 as points
            from sanctions
            where player_id = $1 and type in ('warn', 'rename', 'restrict', 'ban')
                and staff is not null
            union all
            select id::text, action, at, null, staff::text, data ->> 'mode',
                (data ->> 'points')::float8
            from audits
            where target = $1::text and action in ('rating.reset', 'rating.refund')
                and (data ->> 'notice')::boolean is true
            order by at desc limit 100`,
        values: [playerId],
    });
    return rows.map((row) => ({
        id: text(row, "id"),
        source: text(row, "source") as NoticeFact["source"],
        at: time(row, "at"),
        endsAt: maybeTime(row, "ends_at"),
        staff: text(row, "staff"),
        mode: maybeText(row, "mode"),
        points: maybeNum(row, "points"),
    }));
}

/** The player's appeals, by the decision each is about. */
export async function appealsBy(db: Driver, playerId: string): Promise<Report[]> {
    const { rows } = await db.query({
        text: `${REPORT} where r.reporter_id = $1 and r.subject_id = $1 order by r.at desc`,
        values: [playerId],
    });
    return rows.map(report).filter((r) => r.appeal !== null);
}

/** Who made a decision: the staff on a sanction or on a rating audit entry. */
export async function decidedBy(db: Driver, decision: string): Promise<string | null> {
    const { rows } = await db.query({
        text: `select staff::text as staff from sanctions where id::text = $1
            union all
            select staff::text from audits where id::text = $1
            limit 1`,
        values: [decision],
    });
    return rows[0] ? maybeText(rows[0], "staff") : null;
}

// Fair-play refunds

export type RefundSeat = {
    matchId: string;
    playerId: string;
    mode: string;
    /** Rating points the opponent lost in the match. */
    lost: number;
};

/**
 * Opponents' rated seats that lost points to a player since a time, in matches not voided and
 * not refunded before for this player.
 */
export async function refundableSeats(
    db: Driver,
    cheaterId: string,
    since: string,
): Promise<RefundSeat[]> {
    const { rows } = await db.query({
        text: `select o.match_id, o.player_id, m.mode::text as mode,
                (o.rating - o.rating_after)::float8 as lost
            from seats c
            join matches m on m.id = c.match_id
            join seats o on o.match_id = c.match_id and o.seat <> c.seat
            where c.player_id = $1 and m.rated and m.ending <> 'void'
                and c.match_id >= uuidv7_floor($2)
                and o.player_id is not null and o.ghost_match is null
                and o.rating_after is not null and o.rating_after < o.rating
                and not exists (
                    select 1 from audits a
                    where a.action = 'rating.refund' and a.data ->> 'cheater' = $1::text
                        and a.data -> 'matches' ? o.match_id::text
                )
            order by o.match_id`,
        values: [cheaterId, since],
    });
    return rows.map((row) => ({
        matchId: text(row, "match_id"),
        playerId: text(row, "player_id"),
        mode: text(row, "mode"),
        lost: num(row, "lost"),
    }));
}

// Staff and the audit log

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

export type AuditEntry = {
    id: string;
    staff: string;
    action: string;
    target: string;
    reason: string;
    data: unknown;
    at: string;
};

function auditEntry(row: Row): AuditEntry {
    return {
        id: text(row, "id"),
        staff: text(row, "staff"),
        action: text(row, "action"),
        target: text(row, "target"),
        reason: text(row, "reason"),
        data: row.data,
        at: time(row, "at"),
    };
}

/** Audit entries about any of the targets, newest first. */
export async function auditsFor(
    db: Driver,
    target: string | readonly string[],
    limit = 200,
): Promise<AuditEntry[]> {
    const { rows } = await db.query({
        text: `select id, staff::text as staff, action, target, reason, data, at from audits
            where target = any($1::text[]) order by at desc limit $2`,
        values: [typeof target === "string" ? [target] : target, limit],
    });
    return rows.map(auditEntry);
}

// Live config

/** Audit actions the admin's Config page writes; the newest of each is in force. */
export const CONFIG_ACTIONS = ["config.maintenance", "config.min_protocol", "config.flag"] as const;

export type LiveConfig = {
    maintenance: { until: string | null; message: string | null } | null;
    minProtocol: number | null;
    /** Each flag's newest setting, with the reason given for it. */
    flags: { name: string; on: boolean; reason: string }[];
};

/**
 * Maintenance, the minimum protocol and the feature flags, from the newest config audit of each
 * kind (and each flag name). Maintenance data is `{ on, until, message }`, the minimum
 * protocol's `{ version }` and a flag's `{ name, on }`.
 */
export async function liveConfig(db: Driver): Promise<LiveConfig> {
    const { rows } = await db.query({
        text: `select distinct on (action, data ->> 'name') action, data, reason from audits
            where target = 'config' and action = any($1::text[])
            order by action, data ->> 'name', at desc`,
        values: [CONFIG_ACTIONS],
    });
    const config: LiveConfig = { maintenance: null, minProtocol: null, flags: [] };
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
        if (row.action === "config.flag" && typeof data.name === "string") {
            config.flags.push({
                name: data.name,
                on: data.on === true,
                reason: text(row, "reason"),
            });
        }
    }
    config.flags.sort((a, b) => a.name.localeCompare(b.name));
    return config;
}
