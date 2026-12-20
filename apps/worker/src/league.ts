// Weekly leagues (product.md 3.2): joining a group on the first XP of the week, the league screen
// (`GET /v1/league`), the hourly settlement that writes `members.move` for each timezone band
// whose week has ended, and the reminders three hours before a week ends. Points and places are
// computed from the week's facts by the rules, never stored.
import { Hono } from "hono";

import type { League, LeagueRow } from "@rally/contract/league";
import type { Driver } from "@rally/db/driver";
import { dueGroups, groupsOf, joinGroup, memberships, openGroups, settle } from "@rally/db/leagues";
import { isGuest, playerById } from "@rally/db/players";
import { ratingsFor } from "@rally/db/ratings";
import { zoneOffset } from "@rally/rules/calendar";
import { START } from "@rally/rules/glicko";
import type { Division } from "@rally/rules/divisions";
import {
    BANDS,
    PROMOTED,
    RELEGATED,
    TIERS,
    bandFor,
    nextTier,
    promotionGap,
    tierName,
    weekEnds,
    weekOf,
    weekStarts,
} from "@rally/rules/leagues";

import { ApiError, identify, type App } from "./api.ts";
import { iso, now } from "./clock.ts";
import { database } from "./database.ts";
import type { Env } from "./env.ts";
import { modesFor, tableOf, type LeagueGroup } from "./progress.ts";
import { sendPush, type Push } from "./push.ts";

const HOUR_MS = 3_600_000;
/** The league-ending reminder goes out at Sunday 18:00, three hours before the week ends. */
const ENDING_NOTICE_MS = 3 * HOUR_MS;
/** Places either side of a line that count as close to it. */
const NEAR_LINE = 3;
const TABLE_CACHE_SECONDS = 30;

async function sprintDivision(db: Driver, playerId: string, at: number): Promise<Division | null> {
    const modes = await modesFor(db, playerId, at);
    return (modes.find((m) => m.mode === "sprint")?.division ?? null) as Division | null;
}

/** The player's timezone band now. */
export function bandOf(timezone: string, at: number): number {
    return bandFor(zoneOffset(at, timezone));
}

/**
 * Puts an account in this week's group if they aren't in one yet: the first open group of their
 * tier and band, or a new one. Called after anything that earns XP. Guests aren't in leagues, and
 * nothing joins between a week's end on Sunday at 21:00 and the next week's start.
 */
export async function enrol(db: Driver, playerId: string, at: number): Promise<boolean> {
    const player = await playerById(db, playerId);
    if (!player || isGuest(player) || player.deletedAt) return false;
    const band = bandOf(player.timezone, at);
    const week = weekOf(at, band);
    if (at >= weekEnds(week, band) || at < weekStarts(week, band)) return false;
    const past = await memberships(db, playerId, 2);
    if (past.some((m) => m.week === week)) return false;
    const last = past.find((m) => m.week < week) ?? null;
    const tier = nextTier(last, last ? null : await sprintDivision(db, playerId, at));
    const [open] = await openGroups(db, week, tier, band);
    await db.transaction(
        joinGroup({
            playerId,
            groupId: open?.id ?? null,
            newGroupId: crypto.randomUUID(),
            week,
            tier,
            band,
            at: iso(at),
        }),
    );
    return true;
}

type TableRow = Awaited<ReturnType<typeof tableOf>>[number];

/** The table, kept 30 seconds in the Cache API so an open league screen doesn't recompute it. */
function tableKey(leagueId: string): Request {
    return new Request(`https://cache.rally.internal/leagues/${leagueId}`);
}

async function tableCache(): Promise<Cache | null> {
    return typeof caches === "undefined" ? null : caches.open("rally");
}

async function cachedTable(db: Driver, group: LeagueGroup): Promise<TableRow[]> {
    const key = tableKey(group.leagueId);
    const cache = await tableCache();
    const hit = await cache?.match(key);
    if (hit) return (await hit.json()) as TableRow[];
    const rows = await tableOf(db, group);
    await cache?.put(
        key,
        Response.json(rows, { headers: { "cache-control": `max-age=${TABLE_CACHE_SECONDS}` } }),
    );
    return rows;
}

function leagueRow(row: TableRow, settled: boolean, rating: number): LeagueRow {
    const move = settled && row.stored !== null ? row.stored : row.move;
    return {
        player: { id: row.playerId, username: row.username },
        rating: Math.round(rating),
        place: row.place,
        points: Math.round(row.points),
        move: move > 0 ? 1 : move < 0 ? -1 : 0,
        badge: row.badge,
    };
}

export const leagues = new Hono<App>();

leagues.get("/v1/league", async (c) => {
    const me = await identify(c, "GET /v1/league");
    const db = database(c.env);
    const at = now();
    const player = await playerById(db, me.playerId);
    if (!player || player.deletedAt) throw new ApiError("not_found", "Finish signing up first.");
    const past = await memberships(db, player.id, 3);
    const current = past.find((m) => m.week === weekOf(at, m.band)) ?? null;
    const settledBefore = past.find((m) => m.move !== null && m !== current) ?? null;
    if (!current) {
        const band = bandOf(player.timezone, at);
        const week = weekOf(at, band);
        const last = past.find((m) => m.week < week) ?? null;
        const tier = nextTier(last, last ? null : await sprintDivision(db, player.id, at));
        return c.json<League>({
            week,
            tier,
            band,
            startsAt: iso(weekStarts(week, band)),
            endsAt: iso(weekEnds(week, band)),
            state: "none",
            rows: [],
            promotionGap: null,
            lastMove: settledBefore
                ? {
                      week: settledBefore.week,
                      tier: settledBefore.tier,
                      move: settledBefore.move ?? 0,
                  }
                : null,
        });
    }
    const ended = at >= weekEnds(current.week, current.band);
    const rows = await cachedTable(db, current);
    const mine = rows.find((r) => r.playerId === player.id);
    const ratings = new Map(
        rows.length > 0
            ? (
                  await ratingsFor(
                      db,
                      rows.map((r) => r.playerId),
                      "sprint",
                  )
              ).map((r) => [r.playerId, r.rating])
            : [],
    );
    const settled = rows.length > 0 && rows.every((r) => r.stored !== null);
    const lastMove = settled
        ? { week: current.week, tier: current.tier, move: mine?.stored ?? 0 }
        : settledBefore
          ? { week: settledBefore.week, tier: settledBefore.tier, move: settledBefore.move ?? 0 }
          : null;
    return c.json<League>({
        week: current.week,
        tier: current.tier,
        band: current.band,
        startsAt: iso(weekStarts(current.week, current.band)),
        endsAt: iso(weekEnds(current.week, current.band)),
        state: ended && !settled ? "settling" : "open",
        rows: rows.map((r) => leagueRow(r, settled, ratings.get(r.playerId) ?? START.rating)),
        promotionGap: mine ? promotionGap(rows, player.id, current.tier) : null,
        lastMove,
    });
});

function ordinal(n: number): string {
    const tens = n % 100;
    if (tens >= 11 && tens <= 13) return `${n}th`;
    return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

function resultPush(playerId: string, tier: number, move: number): Push {
    const next = tierName(tier + move);
    return {
        playerId,
        category: "leagueResult",
        title:
            move > 0
                ? `You moved up to ${next}`
                : move < 0
                  ? `You moved down to ${next}`
                  : `You stayed in ${next}`,
        body: "This week's league has started. Your first XP puts you in a new group.",
        path: "/league",
    };
}

/**
 * Settles every group whose week has ended in its band and isn't settled yet, oldest first:
 * computes the final table and writes each member's move once. Members are told the result.
 */
export async function settleLeagues(env: Env, db: Driver, at: number): Promise<string> {
    const latest = weekOf(at, BANDS - 1);
    const due = (await dueGroups(db, latest)).filter((g) => weekEnds(g.week, g.band) <= at);
    let members = 0;
    for (const group of due) {
        const ref: LeagueGroup = { leagueId: group.id, ...group };
        const rows = await tableOf(db, ref);
        const moves = rows.map((r) => ({
            playerId: r.playerId,
            move: (r.move > 0 ? 1 : r.move < 0 ? -1 : 0) as -1 | 0 | 1,
        }));
        const { rows: written } = await db.query(settle(group.id, moves));
        // A cached table would keep saying the week is being settled.
        await (await tableCache())?.delete(tableKey(group.id));
        const mine = new Set(written.map((r) => String(r.player_id)));
        const told = moves.filter((m) => mine.has(m.playerId));
        members += told.length;
        await Promise.allSettled(
            told.map((m) => sendPush(env, db, resultPush(m.playerId, group.tier, m.move), at)),
        );
    }
    return `settled ${due.length} league groups (${members} members)`;
}

function nearLine(place: number, size: number, tier: number): boolean {
    const top = tier >= TIERS.length - 1;
    const bottom = tier <= 0;
    const promotion = !top && place >= PROMOTED - NEAR_LINE + 1 && place <= PROMOTED + NEAR_LINE;
    const relegateFrom = Math.max(PROMOTED, size - RELEGATED) + 1;
    const relegation =
        !bottom &&
        size > PROMOTED &&
        place >= relegateFrom - NEAR_LINE &&
        place <= relegateFrom + NEAR_LINE - 1;
    return promotion || relegation;
}

/**
 * At Sunday 18:00 in each band's reference time, tells players within three places of the
 * promotion or relegation line that the week ends in three hours.
 */
export async function leagueEndingPushes(env: Env, db: Driver, at: number): Promise<string> {
    let sent = 0;
    for (let band = 0; band < BANDS; band++) {
        const week = weekOf(at, band);
        const notice = weekEnds(week, band) - ENDING_NOTICE_MS;
        if (at < notice || at >= notice + HOUR_MS) continue;
        for (const group of await groupsOf(db, week, band)) {
            const rows = await tableOf(db, { leagueId: group.id, ...group });
            for (const row of rows) {
                if (!nearLine(row.place, rows.length, group.tier)) continue;
                const outcome = await sendPush(
                    env,
                    db,
                    {
                        playerId: row.playerId,
                        category: "leagueEnding",
                        title: "Your league ends in 3 hours",
                        body: `You're ${ordinal(row.place)} of ${rows.length}, close to a line. A duel or today's daily still counts.`,
                        path: "/league",
                    },
                    at,
                    { once: true },
                );
                if (outcome === "sent") sent += 1;
            }
        }
    }
    return `league ending reminders ${sent}`;
}
