// Match history (`GET /v1/history`) and one past match (`GET /v1/matches/:id`), which the result
// screen rebuilds with the rules package. Free players open the full result of their last 20
// duels; Pro opens every one.
import { Hono } from "hono";

import type { HistoryPage, HistoryQuery, MatchRecord } from "@rally/contract/history";
import { MatchId } from "@rally/contract/primitives";
import type { RecentDuel } from "@rally/contract/profile";
import { RoomSettings } from "@rally/contract/room";
import type { Driver } from "@rally/db/driver";
import { history, matchRecord, type HistoryRow } from "@rally/db/matches";
import { proFor } from "@rally/db/money";

import { ApiError, identify, queried, type App } from "./api.ts";
import { database } from "./database.ts";

/** Free players open the full result of this many of their latest duels. */
export const OPENABLE_FREE = 20;

export function recentDuel(row: HistoryRow): RecentDuel {
    const voided = row.ending === "void" || row.result === null;
    return {
        matchId: row.matchId,
        mode: row.mode,
        rated: row.rated,
        opponent:
            row.opponent?.playerId != null
                ? { id: row.opponent.playerId, username: row.opponent.username }
                : null,
        ghost: row.opponent?.ghost ?? false,
        result: voided ? "void" : row.result === 1 ? "won" : row.result === 0 ? "lost" : "drew",
        score: [row.score, row.opponent?.score ?? 0],
        change:
            row.rated && row.rating !== null && row.ratingAfter !== null
                ? row.ratingAfter - row.rating
                : null,
    };
}

/** The oldest match a free player can still open, or null when every match is openable. */
async function openableFrom(db: Driver, playerId: string): Promise<string | null> {
    const latest = await history(db, playerId, { limit: OPENABLE_FREE });
    return latest.length < OPENABLE_FREE ? null : (latest.at(-1)?.matchId ?? null);
}

export const matches = new Hono<App>();

matches.get("/v1/history", async (c) => {
    const me = await identify(c, "GET /v1/history");
    const query = queried<HistoryQuery>(c, "GET /v1/history");
    const before = query.cursor ? MatchId.safeParse(query.cursor) : null;
    if (before && !before.success) throw new ApiError("bad_request", "Unknown cursor.");
    const db = database(c.env);
    const [rows, pro, from] = await Promise.all([
        history(db, me.playerId, {
            ...(query.mode ? { mode: query.mode } : {}),
            ...(query.rated ? { rated: query.rated === "true" } : {}),
            ...(before?.data ? { before: before.data } : {}),
            limit: query.limit,
        }),
        proFor(db, me.playerId),
        openableFrom(db, me.playerId),
    ]);
    return c.json<HistoryPage>({
        items: rows.map((row) => ({
            ...recentDuel(row),
            kind: row.kind,
            endedAt: row.endedAt,
            openable: pro.pro || from === null || row.matchId >= from,
        })),
        next: rows.length === query.limit ? (rows.at(-1)?.matchId ?? null) : null,
    });
});

matches.get("/v1/matches/:id", async (c) => {
    const me = await identify(c, "GET /v1/matches/:id");
    const id = MatchId.safeParse(c.req.param("id").toLowerCase());
    if (!id.success) throw new ApiError("not_found", "No such match.");
    const db = database(c.env);
    const record = await matchRecord(db, id.data);
    if (!record) throw new ApiError("not_found", "No such match.");
    const you = record.seats.find((s) => s.playerId === me.playerId)?.seat ?? null;
    if (you !== null) {
        const [pro, from] = await Promise.all([
            proFor(db, me.playerId),
            openableFrom(db, me.playerId),
        ]);
        if (!pro.pro && from !== null && record.id < from) {
            throw new ApiError("pro_required", "Older results open with Pro.");
        }
    }
    const settings = record.kind === "room" ? RoomSettings.safeParse(record.settings) : null;
    return c.json<MatchRecord>({
        id: record.id,
        mode: record.mode,
        kind: record.kind,
        rated: record.rated,
        seed: record.seed,
        generator: record.generator,
        settings: settings?.success ? settings.data : null,
        startedAt: record.startedAt,
        endedAt: record.endedAt,
        ending: record.ending,
        seats: record.seats.map((seat) => {
            const shown = seat.ghostOf ?? { playerId: seat.playerId, username: seat.username };
            return {
                seat: seat.seat,
                player: shown.playerId ? { id: shown.playerId, username: shown.username } : null,
                ghost: seat.ghostOf !== null,
                result: seat.result,
                rating: seat.rating,
                deviation: seat.deviation,
                ratingAfter: seat.ratingAfter,
                deviationAfter: seat.deviationAfter,
                answers: seat.answers.map((a) => ({
                    idx: a.idx,
                    template: a.template,
                    ms: a.ms,
                    wrong: a.wrong,
                    value: a.value,
                })),
            };
        }),
        you,
    });
});
