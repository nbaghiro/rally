// Leaderboards (product.md 3.3): one board per mode by rating, global, by country and among
// friends. Global and country boards and each player's place on them are ranked in SQL and kept
// 60 seconds in the Cache API; friends boards are read fresh. Hidden, held, provisional and
// inactive players are left off by the `boards` view, and the reply says which applies to you.
import { Hono } from "hono";

import type { Leaderboard, LeaderboardQuery } from "@rally/contract/leaderboard";
import { Mode } from "@rally/contract/primitives";
import {
    board,
    friendsBoard,
    ineligible,
    place,
    type BoardRow,
    type Place,
} from "@rally/db/boards";
import type { Driver } from "@rally/db/driver";
import { playerById } from "@rally/db/players";

import { ApiError, identify, queried, type App } from "./api.ts";
import { database } from "./database.ts";

export const BOARD_SIZE = 100;
export const BOARD_CACHE_SECONDS = 60;

/** Reads through the Cache API: a hit within the minute, or the query and a fresh entry. */
async function cached<T>(key: string, read: () => Promise<T>): Promise<T> {
    const request = new Request(`https://cache.rally.internal/${key}`);
    const cache = typeof caches === "undefined" ? null : await caches.open("rally");
    const hit = await cache?.match(request);
    if (hit) return (await hit.json()) as T;
    const value = await read();
    await cache?.put(
        request,
        Response.json(value, {
            headers: { "cache-control": `max-age=${BOARD_CACHE_SECONDS}` },
        }),
    );
    return value;
}

function rowOf(row: BoardRow): Leaderboard["rows"][number] {
    return {
        rank: row.rank,
        player: { id: row.playerId, username: row.username },
        country: row.country,
        rating: Math.round(row.rating),
    };
}

async function placeOn(
    db: Driver,
    mode: Mode,
    playerId: string,
    country: boolean,
): Promise<Place | null> {
    const scope = country ? "country" : "global";
    const found = await cached(`boards/${mode}/${scope}/place/${playerId}`, async () => ({
        place: await place(db, { mode, playerId, country }),
    }));
    return found.place;
}

export const boards = new Hono<App>();

boards.get("/v1/leaderboards/:mode", async (c) => {
    const me = await identify(c, "GET /v1/leaderboards/:mode");
    const mode = Mode.safeParse(c.req.param("mode"));
    if (!mode.success) throw new ApiError("not_found", "No such mode.");
    const query = queried<LeaderboardQuery>(c, "GET /v1/leaderboards/:mode");
    const db = database(c.env);
    const player = await playerById(db, me.playerId);
    if (!player) throw new ApiError("not_found", "Finish signing up first.");

    if (query.scope === "friends") {
        if (me.guest) throw new ApiError("account_required");
        const rows = await friendsBoard(db, mode.data, player.id);
        const mine = rows.find((r) => r.playerId === player.id);
        return c.json<Leaderboard>({
            mode: mode.data,
            scope: "friends",
            country: null,
            rows: rows.slice(0, 500).map(rowOf),
            you: mine
                ? { rank: mine.rank, of: rows.length, rating: Math.round(mine.rating) }
                : null,
            ineligible: null,
        });
    }

    const country = query.scope === "country" ? (query.country ?? player.country) : null;
    if (query.scope === "country" && !country) {
        throw new ApiError("bad_request", "Pick a country for this board.", { field: "country" });
    }
    const rows = await cached(`boards/${mode.data}/${country ?? "global"}`, () =>
        board(db, { mode: mode.data, country, limit: BOARD_SIZE }),
    );
    // A place on another country's board means nothing to the viewer, so it's only shown at home.
    const mine =
        country === null || country === player.country
            ? await placeOn(db, mode.data, player.id, country !== null)
            : null;
    return c.json<Leaderboard>({
        mode: mode.data,
        scope: query.scope,
        country,
        rows: rows.map(rowOf),
        you: mine ? { rank: mine.rank, of: mine.of, rating: Math.round(mine.rating) } : null,
        ineligible: mine ? null : await shownReason(db, mode.data, player.id),
    });
});

/** Why you're missing from a board, except a fair-play hold, which is never told (product.md 5.4). */
async function shownReason(db: Driver, mode: Mode, playerId: string) {
    const reason = await ineligible(db, mode, playerId);
    return reason === "held" ? null : reason;
}
