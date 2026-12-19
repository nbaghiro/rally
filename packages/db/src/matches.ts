// Matches, seats and answers: the result write a `Duel` makes at the end, and the reads for
// history, the result screen, head-to-head, the pair limit and aborts.
import type { Driver, Statement } from "./driver.ts";
import { bool, json, maybeNum, maybeText, num, text, time, type Row } from "./rows.ts";

export type Mode = "sprint" | "reach" | "recall";
export type Kind = "queue" | "friend" | "room" | "ghost";
export type Ending = "finished" | "resign" | "forfeit" | "abort" | "void";
export type Result = 1 | 0.5 | 0 | null;

export type AnswerFact = {
    idx: number;
    template: number;
    /** Server time from shown to correct; null when missed. */
    ms: number | null;
    wrong: number;
    /** Reach: the best tile. Recall: the typed sum. */
    value: number | null;
};

export type SeatFact = {
    seat: number;
    /** Null for a ghost seat. */
    playerId: string | null;
    /** The recorded seat a ghost plays back. */
    ghost: { matchId: string; seat: number } | null;
    result: Result;
    rating: number | null;
    deviation: number | null;
    ratingAfter: number | null;
    deviationAfter: number | null;
    volatilityAfter: number | null;
    suspicion: number | null;
    answers: AnswerFact[];
};

export type RatingFact = {
    playerId: string;
    rating: number;
    deviation: number;
    volatility: number;
};

/** Everything a finished, aborted or void duel writes, in one transaction. */
export type MatchWrite = {
    id: string;
    mode: Mode;
    kind: Kind;
    rated: boolean;
    seed: number;
    generator: number;
    settings: Record<string, unknown>;
    room: string | null;
    colo: string;
    startedAt: string;
    endedAt: string;
    ending: Ending;
    seats: SeatFact[];
    /** The new Glicko-2 state of each rated live player, as of `endedAt`. */
    ratings: RatingFact[];
    /** Local dates that now count for a player's streak. */
    days: { playerId: string; day: string }[];
};

/**
 * The statements for a match write, for `Driver.transaction`. The match id is the idempotency
 * key, and every statement is safe to run twice: a retried write from the outbox changes
 * nothing, and a rating is never moved back past a later game or reset.
 */
export function matchWrite(match: MatchWrite): Statement[] {
    const answers = match.seats.flatMap((seat) =>
        seat.answers.map((answer) => ({ seat: seat.seat, ...answer })),
    );
    const statements: Statement[] = [
        {
            text: `insert into matches (id, mode, kind, rated, seed, generator, settings, room, colo,
                    started_at, ended_at, ending)
                values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
                on conflict (id) do nothing`,
            values: [
                match.id,
                match.mode,
                match.kind,
                match.rated,
                match.seed,
                match.generator,
                JSON.stringify(match.settings),
                match.room,
                match.colo,
                match.startedAt,
                match.endedAt,
                match.ending,
            ],
        },
        {
            text: `insert into seats (match_id, seat, player_id, ghost_match, ghost_seat, result,
                    rating, deviation, rating_after, deviation_after, volatility_after, suspicion)
                select $1::uuid, * from unnest($2::smallint[], $3::uuid[], $4::uuid[], $5::smallint[],
                    $6::numeric[], $7::real[], $8::real[], $9::real[], $10::real[], $11::real[],
                    $12::real[])
                on conflict (match_id, seat) do nothing`,
            values: [
                match.id,
                match.seats.map((s) => s.seat),
                match.seats.map((s) => s.playerId),
                match.seats.map((s) => s.ghost?.matchId ?? null),
                match.seats.map((s) => s.ghost?.seat ?? null),
                match.seats.map((s) => s.result),
                match.seats.map((s) => s.rating),
                match.seats.map((s) => s.deviation),
                match.seats.map((s) => s.ratingAfter),
                match.seats.map((s) => s.deviationAfter),
                match.seats.map((s) => s.volatilityAfter),
                match.seats.map((s) => s.suspicion),
            ],
        },
    ];
    if (answers.length > 0) {
        statements.push({
            text: `insert into answers (match_id, seat, idx, template, ms, wrong, value)
                select $1::uuid, * from unnest($2::smallint[], $3::smallint[], $4::smallint[],
                    $5::integer[], $6::smallint[], $7::integer[])
                on conflict (match_id, seat, idx) do nothing`,
            values: [
                match.id,
                answers.map((a) => a.seat),
                answers.map((a) => a.idx),
                answers.map((a) => a.template),
                answers.map((a) => a.ms),
                answers.map((a) => a.wrong),
                answers.map((a) => a.value),
            ],
        });
    }
    for (const rating of match.ratings) {
        statements.push(ratingWrite(rating, match.mode, match.endedAt));
    }
    if (match.days.length > 0) {
        statements.push({
            text: `insert into days (player_id, day)
                select * from unnest($1::uuid[], $2::date[]) on conflict do nothing`,
            values: [match.days.map((d) => d.playerId), match.days.map((d) => d.day)],
        });
    }
    return statements;
}

/** Sets a player's current rating in a mode unless a later game or reset already has. */
export function ratingWrite(rating: RatingFact, mode: Mode, playedAt: string): Statement {
    return {
        text: `insert into ratings (player_id, mode, rating, deviation, volatility, played_at)
            values ($1, $2, $3, $4, $5, $6)
            on conflict (player_id, mode) do update set
                rating = excluded.rating,
                deviation = excluded.deviation,
                volatility = excluded.volatility,
                played_at = excluded.played_at
            where ratings.played_at <= excluded.played_at`,
        values: [
            rating.playerId,
            mode,
            rating.rating,
            rating.deviation,
            rating.volatility,
            playedAt,
        ],
    };
}

export type HistoryRow = {
    matchId: string;
    mode: Mode;
    kind: Kind;
    rated: boolean;
    ending: Ending;
    startedAt: string;
    endedAt: string;
    seat: number;
    result: Result;
    rating: number | null;
    ratingAfter: number | null;
    score: number;
    /** The fair-play score of the player's seat, for the admin's player file. */
    suspicion: number | null;
    /** The other seat (the first one, in a room). Null when the player sat alone. */
    opponent: {
        /** The live player, or the recorded player behind a ghost; null once deleted. */
        playerId: string | null;
        username: string | null;
        ghost: boolean;
        score: number;
    } | null;
};

const HISTORY = `
    select m.id, m.mode, m.kind, m.rated, m.ending, m.started_at, m.ended_at,
        me.seat, me.result::float8 as result, me.rating, me.rating_after, ms.score,
        me.suspicion,
        op.seat as op_seat, (op.ghost_match is not null) as op_ghost,
        coalesce(op.player_id, src.player_id) as op_player, opp.username as op_username,
        os.score as op_score
    from seats me
    join matches m on m.id = me.match_id
    join scores ms on ms.match_id = me.match_id and ms.seat = me.seat
    left join lateral (
        select * from seats o where o.match_id = me.match_id and o.seat <> me.seat
        order by o.seat limit 1
    ) op on true
    left join seats src on src.match_id = op.ghost_match and src.seat = op.ghost_seat
    left join players opp on opp.id = coalesce(op.player_id, src.player_id)
    left join scores os on os.match_id = op.match_id and os.seat = op.seat`;

function historyRow(row: Row): HistoryRow {
    return {
        matchId: text(row, "id"),
        mode: text(row, "mode") as Mode,
        kind: text(row, "kind") as Kind,
        rated: bool(row, "rated"),
        ending: text(row, "ending") as Ending,
        startedAt: time(row, "started_at"),
        endedAt: time(row, "ended_at"),
        seat: num(row, "seat"),
        result: maybeNum(row, "result") as Result,
        rating: maybeNum(row, "rating"),
        ratingAfter: maybeNum(row, "rating_after"),
        score: num(row, "score"),
        suspicion: maybeNum(row, "suspicion"),
        opponent:
            row.op_seat === null || row.op_seat === undefined
                ? null
                : {
                      playerId: maybeText(row, "op_player"),
                      username: maybeText(row, "op_username"),
                      ghost: bool(row, "op_ghost"),
                      score: num(row, "op_score"),
                  },
    };
}

/** A player's matches, newest first. `before` is the last match id of the previous page. */
export async function history(
    db: Driver,
    playerId: string,
    options: { mode?: Mode; rated?: boolean; before?: string; limit: number },
): Promise<HistoryRow[]> {
    const { rows } = await db.query({
        text: `${HISTORY}
            where me.player_id = $1
                and ($2::mode is null or m.mode = $2::mode)
                and ($3::boolean is null or m.rated = $3)
                and ($4::uuid is null or me.match_id < $4::uuid)
            order by me.match_id desc
            limit $5`,
        values: [
            playerId,
            options.mode ?? null,
            options.rated ?? null,
            options.before ?? null,
            options.limit,
        ],
    });
    return rows.map(historyRow);
}

/** Matches the player finished, aborts and voids left out, for the profile's duel count. */
export async function duelCount(db: Driver, playerId: string): Promise<number> {
    const { rows } = await db.query({
        text: `select count(*)::integer as n from seats s join matches m on m.id = s.match_id
            where s.player_id = $1 and m.ending not in ('void', 'abort')`,
        values: [playerId],
    });
    return rows[0] ? num(rows[0], "n") : 0;
}

export type SeatRecord = Omit<SeatFact, "answers"> & {
    username: string | null;
    /** For a ghost seat, the recorded player. */
    ghostOf: { playerId: string | null; username: string | null } | null;
    score: number;
    answers: AnswerFact[];
};

export type MatchRecord = Omit<MatchWrite, "seats" | "ratings" | "days"> & {
    seats: SeatRecord[];
};

/** One match with every seat and answer, for the result screen and the match inspector. */
export async function matchRecord(db: Driver, matchId: string): Promise<MatchRecord | null> {
    const found = await db.query({
        text: `select id, mode, kind, rated, seed::float8 as seed, generator, settings, room, colo,
                started_at, ended_at, ending
            from matches where id = $1`,
        values: [matchId],
    });
    const match = found.rows[0];
    if (!match) return null;
    const seats = await db.query({
        text: `select s.seat, s.player_id, p.username, s.ghost_match, s.ghost_seat,
                src.player_id as ghost_player, gp.username as ghost_username,
                s.result::float8 as result, s.rating, s.deviation, s.rating_after,
                s.deviation_after, s.volatility_after, s.suspicion, sc.score,
                coalesce((
                    select json_agg(json_build_object('idx', a.idx, 'template', a.template,
                        'ms', a.ms, 'wrong', a.wrong, 'value', a.value) order by a.idx)
                    from answers a where a.match_id = s.match_id and a.seat = s.seat
                ), '[]') as answers
            from seats s
            join scores sc on sc.match_id = s.match_id and sc.seat = s.seat
            left join players p on p.id = s.player_id
            left join seats src on src.match_id = s.ghost_match and src.seat = s.ghost_seat
            left join players gp on gp.id = src.player_id
            where s.match_id = $1
            order by s.seat`,
        values: [matchId],
    });
    return {
        id: text(match, "id"),
        mode: text(match, "mode") as Mode,
        kind: text(match, "kind") as Kind,
        rated: bool(match, "rated"),
        seed: num(match, "seed"),
        generator: num(match, "generator"),
        settings: json<Record<string, unknown>>(match, "settings"),
        room: maybeText(match, "room"),
        colo: text(match, "colo"),
        startedAt: time(match, "started_at"),
        endedAt: time(match, "ended_at"),
        ending: text(match, "ending") as Ending,
        seats: seats.rows.map((row) => ({
            seat: num(row, "seat"),
            playerId: maybeText(row, "player_id"),
            username: maybeText(row, "username"),
            ghost:
                row.ghost_match === null
                    ? null
                    : { matchId: text(row, "ghost_match"), seat: num(row, "ghost_seat") },
            ghostOf:
                row.ghost_match === null
                    ? null
                    : {
                          playerId: maybeText(row, "ghost_player"),
                          username: maybeText(row, "ghost_username"),
                      },
            result: maybeNum(row, "result") as Result,
            rating: maybeNum(row, "rating"),
            deviation: maybeNum(row, "deviation"),
            ratingAfter: maybeNum(row, "rating_after"),
            deviationAfter: maybeNum(row, "deviation_after"),
            volatilityAfter: maybeNum(row, "volatility_after"),
            suspicion: maybeNum(row, "suspicion"),
            score: num(row, "score"),
            answers: json<AnswerFact[]>(row, "answers"),
        })),
    };
}

/** Wins, losses and draws of one player against another, from the `rivals` view. */
export async function headToHead(
    db: Driver,
    playerId: string,
    opponentId: string,
): Promise<{ won: number; lost: number; drew: number }> {
    const { rows } = await db.query({
        text: "select won, lost, drew from rivals where player_id = $1 and opponent_id = $2",
        values: [playerId, opponentId],
    });
    const row = rows[0];
    if (!row) return { won: 0, lost: 0, drew: 0 };
    return { won: num(row, "won"), lost: num(row, "lost"), drew: num(row, "drew") };
}

/**
 * End times of the rated matches two players have played each other since `since`, for the
 * limit of 3 rated games per pair in 24 hours.
 */
export async function pairTimes(
    db: Driver,
    a: string,
    b: string,
    since: string,
): Promise<string[]> {
    const { rows } = await db.query({
        text: `select m.ended_at from seats x
            join seats y on y.match_id = x.match_id and y.seat <> x.seat
            join matches m on m.id = x.match_id
            where x.player_id = $1 and y.player_id = $2 and m.rated
                and x.match_id >= uuidv7_floor($3::timestamptz - interval '1 hour')
                and m.ended_at >= $3
            order by m.ended_at`,
        values: [a, b, since],
    });
    return rows.map((row) => time(row, "ended_at"));
}

/**
 * End times of a player's rated matches since `since`, by opponent, for the queue ticket's pair
 * limit. Ghost seats and rooms of three or more have no single live opponent and are left out.
 */
export async function pairHistory(
    db: Driver,
    playerId: string,
    since: string,
): Promise<Record<string, string[]>> {
    const { rows } = await db.query({
        text: `select y.player_id as opponent, m.ended_at from seats x
            join seats y on y.match_id = x.match_id and y.seat <> x.seat
            join matches m on m.id = x.match_id
            where x.player_id = $1 and y.player_id is not null and m.rated
                and x.match_id >= uuidv7_floor($2::timestamptz - interval '1 hour')
                and m.ended_at >= $2
            order by m.ended_at`,
        values: [playerId, since],
    });
    const pairs: Record<string, string[]> = {};
    for (const row of rows) {
        const opponent = text(row, "opponent");
        (pairs[opponent] ??= []).push(time(row, "ended_at"));
    }
    return pairs;
}

/** When the player's aborts in the last 24 hours happened, for the rules' abort cooldown. */
export async function abortTimes(db: Driver, playerId: string): Promise<string[]> {
    const { rows } = await db.query({
        text: `select m.ended_at from seats s join matches m on m.id = s.match_id
            where s.player_id = $1 and m.ending = 'abort'
                and s.match_id >= uuidv7_floor(now() - interval '25 hours')
                and m.ended_at > now() - interval '24 hours'
            order by m.ended_at`,
        values: [playerId],
    });
    return rows.map((row) => time(row, "ended_at"));
}

/** Room codes used in the last 7 days, so a new room never reuses one. */
export async function roomCodeUsed(db: Driver, code: string): Promise<boolean> {
    const { rowCount } = await db.query({
        text: `select 1 from matches where room = $1
                and id >= uuidv7_floor(now() - interval '7 days') limit 1`,
        values: [code],
    });
    return rowCount > 0;
}

/**
 * An admin void. The seats keep their recorded result, and every view that counts results skips
 * void matches; the audit entry goes in the same batch.
 */
export function voidMatch(matchId: string): Statement {
    return { text: "update matches set ending = 'void' where id = $1", values: [matchId] };
}

/** A uuidv7 for a match starting at `at` (epoch ms): the time in the first 48 bits, then random. */
export function matchId(at: number = Date.now()): string {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    let ms = Math.floor(at);
    for (let i = 5; i >= 0; i--) {
        bytes[i] = ms % 256;
        ms = Math.floor(ms / 256);
    }
    bytes[6] = 0x70 | ((bytes[6] ?? 0) & 0x0f);
    bytes[8] = 0x80 | ((bytes[8] ?? 0) & 0x3f);
    const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export type RoomStanding = {
    playerId: string;
    username: string | null;
    played: number;
    wins: number;
    points: number;
};

/**
 * A room's leaderboard since it opened: matches played, wins and points (the score summed over
 * matches) per player. A two-player match is won by its result; a bigger one by the top score.
 * Void and aborted matches don't count.
 */
export async function roomBoard(db: Driver, code: string, since: string): Promise<RoomStanding[]> {
    const { rows } = await db.query({
        text: `with played as (
                select s.player_id, s.result, x.score,
                    max(x.score) over (partition by s.match_id) as top
                from matches m
                join seats s on s.match_id = m.id
                join scores x on x.match_id = s.match_id and x.seat = s.seat
                where m.room = $1 and m.id >= uuidv7_floor($2::timestamptz)
                    and m.ending not in ('void', 'abort') and s.player_id is not null
            )
            select pl.player_id, p.username::text as username, count(*)::integer as played,
                count(*) filter (
                    where pl.result = 1 or (pl.result is null and pl.score = pl.top and pl.top > 0)
                )::integer as wins,
                sum(pl.score)::integer as points
            from played pl join players p on p.id = pl.player_id
            group by pl.player_id, p.username
            order by wins desc, points desc, p.username`,
        values: [code, since],
    });
    return rows.map((row) => ({
        playerId: text(row, "player_id"),
        username: maybeText(row, "username"),
        played: num(row, "played"),
        wins: num(row, "wins"),
        points: num(row, "points"),
    }));
}
