// Weekly leagues: groups of up to 30 per week, tier and timezone band, who is in them, and the
// settlement that records each member's move. Points and places are computed by the rules from
// `activities`; only the move is stored, because it has been announced.
import type { Driver, Statement } from "./driver.ts";
import { day, maybeNum, maybeText, num, text, time } from "./rows.ts";

export const GROUP_SIZE = 30;

export type Group = { id: string; week: string; tier: number; band: number; size: number };

/** Groups for a week, tier and band with room left, fullest first. */
export async function openGroups(
    db: Driver,
    week: string,
    tier: number,
    band: number,
): Promise<Group[]> {
    const { rows } = await db.query({
        text: `select l.id, l.week::text as week, l.tier, l.band, count(m.player_id)::integer as size
            from leagues l left join members m on m.league_id = l.id
            where l.week = $1 and l.tier = $2 and l.band = $3
            group by l.id
            having count(m.player_id) < $4
            order by count(m.player_id) desc, l.id`,
        values: [week, tier, band, GROUP_SIZE],
    });
    return rows.map((row) => ({
        id: text(row, "id"),
        week: day(row, "week"),
        tier: num(row, "tier"),
        band: num(row, "band"),
        size: num(row, "size"),
    }));
}

/**
 * Puts a player in a group: the given one if it still has room, otherwise a new group for the
 * same week, tier and band. Locks the group row so two joins can't overfill it.
 */
export function joinGroup(input: {
    playerId: string;
    groupId: string | null;
    newGroupId: string;
    week: string;
    tier: number;
    band: number;
    at: string;
}): Statement[] {
    return [
        {
            text: "select 1 from leagues where id = $1::uuid for update",
            values: [input.groupId],
        },
        {
            text: `insert into leagues (id, week, tier, band)
                select $1::uuid, $2::date, $3::smallint, $4::smallint
                where $5::uuid is null or (
                    select count(*) from members where league_id = $5::uuid
                ) >= $6
                on conflict do nothing`,
            values: [
                input.newGroupId,
                input.week,
                input.tier,
                input.band,
                input.groupId,
                GROUP_SIZE,
            ],
        },
        {
            text: `insert into members (league_id, player_id, joined_at)
                select case when $2::uuid is not null and (
                        select count(*) from members where league_id = $2::uuid
                    ) < $5 then $2::uuid else $3::uuid end,
                    $1::uuid, $4::timestamptz
                where not exists (
                    select 1 from members m join leagues l on l.id = m.league_id
                    where m.player_id = $1 and l.week = $6
                )`,
            values: [
                input.playerId,
                input.groupId,
                input.newGroupId,
                input.at,
                GROUP_SIZE,
                input.week,
            ],
        },
    ];
}

export type Membership = {
    leagueId: string;
    week: string;
    tier: number;
    band: number;
    joinedAt: string;
    move: number | null;
};

/** The player's groups, newest week first: this week's, and the last one for the next tier. */
export async function memberships(db: Driver, playerId: string, limit = 2): Promise<Membership[]> {
    const { rows } = await db.query({
        text: `select l.id, l.week::text as week, l.tier, l.band, m.joined_at, m.move
            from members m join leagues l on l.id = m.league_id
            where m.player_id = $1 order by l.week desc limit $2`,
        values: [playerId, limit],
    });
    return rows.map((row) => ({
        leagueId: text(row, "id"),
        week: day(row, "week"),
        tier: num(row, "tier"),
        band: num(row, "band"),
        joinedAt: time(row, "joined_at"),
        move: maybeNum(row, "move"),
    }));
}

export async function groupMembers(
    db: Driver,
    leagueId: string,
): Promise<{ playerId: string; username: string | null; joinedAt: string; move: number | null }[]> {
    const { rows } = await db.query({
        text: `select m.player_id, p.username::text as username, m.joined_at, m.move
            from members m join players p on p.id = m.player_id
            where m.league_id = $1 order by m.joined_at, m.player_id`,
        values: [leagueId],
    });
    return rows.map((row) => ({
        playerId: text(row, "player_id"),
        username: maybeText(row, "username"),
        joinedAt: time(row, "joined_at"),
        move: maybeNum(row, "move"),
    }));
}

/** Groups of a week and band not settled yet, for the hourly job. */
export async function unsettled(db: Driver, week: string, band: number): Promise<string[]> {
    const { rows } = await db.query({
        text: `select distinct l.id from leagues l join members m on m.league_id = l.id
            where l.week = $1 and l.band = $2 and m.move is null order by l.id`,
        values: [week, band],
    });
    return rows.map((row) => text(row, "id"));
}

/**
 * Records the settlement. A move, once written, is never changed. Returns the members it wrote,
 * so two runs at once tell each member only once.
 */
export function settle(
    leagueId: string,
    moves: readonly { playerId: string; move: -1 | 0 | 1 }[],
): Statement {
    return {
        text: `update members m set move = x.move
            from unnest($2::uuid[], $3::smallint[]) as x(player_id, move)
            where m.league_id = $1 and m.player_id = x.player_id and m.move is null
            returning m.player_id`,
        values: [leagueId, moves.map((m) => m.playerId), moves.map((m) => m.move)],
    };
}

export type GroupRef = { id: string; week: string; tier: number; band: number };

/** Groups with members still to settle, for weeks up to `lastWeek`, oldest first. */
export async function dueGroups(db: Driver, lastWeek: string): Promise<GroupRef[]> {
    const { rows } = await db.query({
        text: `select l.id, l.week::text as week, l.tier, l.band from leagues l
            where l.week <= $1::date
                and exists (select 1 from members m where m.league_id = l.id and m.move is null)
            order by l.week, l.band, l.id`,
        values: [lastWeek],
    });
    return rows.map((row) => ({
        id: text(row, "id"),
        week: day(row, "week"),
        tier: num(row, "tier"),
        band: num(row, "band"),
    }));
}

/** Every group of a week in a band, for the league-ending reminder. */
export async function groupsOf(db: Driver, week: string, band: number): Promise<GroupRef[]> {
    const { rows } = await db.query({
        text: `select id, week::text as week, tier, band from leagues
            where week = $1 and band = $2 order by id`,
        values: [week, band],
    });
    return rows.map((row) => ({
        id: text(row, "id"),
        week: day(row, "week"),
        tier: num(row, "tier"),
        band: num(row, "band"),
    }));
}
