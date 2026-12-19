// Throwaway databases and fact builders for the `*.db.test.ts` files. Each test file migrates its
// own database on the TEST_DATABASE_URL server and drops it afterwards, so runs never share rows.
import { randomBytes, randomUUID } from "node:crypto";

import pg from "pg";

import { pgDriver, type Driver } from "./driver.ts";
import { matchId, matchWrite, type MatchWrite, type Mode, type SeatFact } from "./matches.ts";
import { migrateDatabase } from "./migrate.ts";

export type TestDatabase = { url: string; db: Driver; drop(): Promise<void> };

async function onServer(server: string, sql: string): Promise<void> {
    const client = new pg.Client({ connectionString: server });
    await client.connect();
    try {
        await client.query(sql);
    } finally {
        await client.end();
    }
}

/** A new, migrated database with partitions from `monthsBack` months ago to next month. */
export async function testDatabase(monthsBack = 4): Promise<TestDatabase> {
    const server = new URL(process.env.TEST_DATABASE_URL ?? "");
    const name = `rally_test_${process.pid}_${randomBytes(3).toString("hex")}`;
    const target = new URL(server);
    target.pathname = `/${name}`;
    await onServer(server.toString(), `create database ${name}`);
    const url = target.toString();
    await migrateDatabase(url);
    const db = pgDriver(url);
    await db.query({
        text: `select make_partitions((date_trunc('month', now()) - make_interval(months => m))::date)
            from generate_series(0, $1::integer) as m`,
        values: [monthsBack],
    });
    return {
        url,
        db,
        drop: () => onServer(server.toString(), `drop database if exists ${name} with (force)`),
    };
}

export const DAY = 86_400_000;

export function iso(at: number): string {
    return new Date(at).toISOString();
}

/** A signed-up player with a username; `extra` overrides any column. */
export async function addPlayer(
    db: Driver,
    username: string | null,
    extra: Partial<{ id: string; country: string; settings: object; createdAt: string }> = {},
): Promise<string> {
    const id = extra.id ?? randomUUID();
    await db.query({
        text: `insert into players (id, username, born, country, timezone, settings, created_at,
                signed_up_at)
            values ($1, $2::citext, '2000-01-01', $3, 'UTC', $4, $5::timestamptz,
                case when $2::citext is null then null else $5::timestamptz end)`,
        values: [
            id,
            username,
            extra.country ?? "GB",
            JSON.stringify(extra.settings ?? {}),
            extra.createdAt ?? iso(Date.now() - 200 * DAY),
        ],
    });
    return id;
}

export type Side = {
    playerId: string | null;
    result?: 1 | 0.5 | 0 | null;
    rating?: number | null;
    after?: number | null;
    ghost?: { matchId: string; seat: number };
    /** Answer times; null for a miss. */
    times?: (number | null)[];
    templates?: number[];
    suspicion?: number | null;
};

/**
 * Writes a two-seat (or longer) match through `matchWrite`, so fixtures take the same path as
 * the Worker. Ratings are written for each live seat with an after-rating.
 */
export async function addMatch(
    db: Driver,
    input: {
        at: number;
        mode?: Mode;
        kind?: MatchWrite["kind"];
        rated?: boolean;
        ending?: MatchWrite["ending"];
        sides: Side[];
        room?: string | null;
        writeRatings?: boolean;
    },
): Promise<string> {
    const id = matchId(input.at - 120_000);
    const seats: SeatFact[] = input.sides.map((side, seat) => {
        const rating = side.rating ?? null;
        const after = side.after ?? null;
        return {
            seat,
            playerId: side.playerId,
            ghost: side.ghost ?? null,
            result: side.result ?? null,
            rating,
            deviation: rating === null ? null : 60,
            ratingAfter: after,
            deviationAfter: after === null ? null : 58,
            volatilityAfter: after === null ? null : 0.06,
            suspicion: side.suspicion ?? null,
            answers: (side.times ?? []).map((ms, idx) => ({
                idx,
                template: side.templates?.[idx] ?? idx % 5,
                ms,
                wrong: ms === null ? 3 : 0,
                value: null,
            })),
        };
    });
    const write: MatchWrite = {
        id,
        mode: input.mode ?? "sprint",
        kind: input.kind ?? "queue",
        rated: input.rated ?? true,
        seed: 1234,
        generator: 1,
        settings: {},
        room: input.room ?? null,
        colo: "LHR",
        startedAt: iso(input.at - 100_000),
        endedAt: iso(input.at),
        ending: input.ending ?? "finished",
        seats,
        ratings:
            input.writeRatings === false
                ? []
                : seats
                      .filter((s) => s.playerId !== null && s.ratingAfter !== null)
                      .map((s) => ({
                          playerId: s.playerId as string,
                          rating: s.ratingAfter as number,
                          deviation: s.deviationAfter as number,
                          volatility: s.volatilityAfter as number,
                      })),
        days: [],
    };
    await db.transaction(matchWrite(write));
    return id;
}

/** `count` rated wins for a player against a fresh opponent each time, ending at `rating`. */
export async function addRatedGames(
    db: Driver,
    playerId: string,
    input: {
        count: number;
        rating: number;
        mode?: Mode;
        until?: number;
        times?: (number | null)[];
    },
): Promise<string[]> {
    const until = input.until ?? Date.now() - DAY;
    const ids: string[] = [];
    for (let i = 0; i < input.count; i++) {
        const opponent = await addPlayer(db, null);
        const before = input.rating - (input.count - i) * 2;
        ids.push(
            await addMatch(db, {
                at: until - (input.count - 1 - i) * 3_600_000,
                mode: input.mode ?? "sprint",
                sides: [
                    {
                        playerId,
                        result: 1,
                        rating: before,
                        after: before + 2,
                        times: input.times ?? [1200, 1500, 900],
                    },
                    { playerId: opponent, result: 0, times: [2000, null, 2500] },
                ],
            }),
        );
    }
    return ids;
}
