// The lobby (`GET /v1/lobby`) and the player's own profile (`GET /v1/players/me`). Every number
// is computed on read in progress.ts; the pending challenges come from the player's object.
import { Hono } from "hono";

import type { Lobby, Profile } from "@rally/contract/profile";
import { firstDay, playFor } from "@rally/db/daily";
import { duelCount, history } from "@rally/db/matches";
import { playerById, type Player } from "@rally/db/players";
import { localDate } from "@rally/rules/calendar";
import { dailyNumber } from "@rally/rules/daily";

import { ApiError, identify, type App } from "./api.ts";
import { now } from "./clock.ts";
import { database } from "./database.ts";
import { recentDuel } from "./history.ts";
import { leagueSpot, levelFor, modesFor, overallOf, streakFor } from "./progress.ts";

const RECENT = 10;

function found(player: Player | null, guest: boolean): Player {
    if (!player) throw new ApiError("not_found", "Finish signing up first.");
    if (player.deletedAt && !guest) throw new ApiError("account_deleted");
    return player;
}

export const profile = new Hono<App>();

profile.get("/v1/lobby", async (c) => {
    const me = await identify(c, "GET /v1/lobby");
    const db = database(c.env);
    const at = now();
    const player = await found(await playerById(db, me.playerId), me.guest);
    const today = localDate(at, player.timezone);
    const [modes, streak, league, play, launch, pending] = await Promise.all([
        modesFor(db, player.id, at),
        streakFor(db, player.id, player.timezone, at),
        me.guest ? Promise.resolve(null) : leagueSpot(db, player.id, at),
        playFor(db, player.id, today),
        firstDay(db),
        c.env.PLAYER.getByName(player.id)
            .pendingChallenges()
            .catch(() => 0),
    ]);
    return c.json<Lobby>({
        playerId: player.id,
        modes,
        league,
        daily: {
            day: today,
            number: Math.max(1, dailyNumber(today, launch ?? today)),
            state: !play ? "open" : play.closedAt ? "done" : "playing",
        },
        streak,
        pendingChallenges: pending,
    });
});

profile.get("/v1/players/me", async (c) => {
    const me = await identify(c, "GET /v1/players/me");
    const db = database(c.env);
    const at = now();
    const player = await found(await playerById(db, me.playerId), me.guest);
    const [modes, streak, level, duels, recent] = await Promise.all([
        modesFor(db, player.id, at),
        streakFor(db, player.id, player.timezone, at),
        levelFor(db, player.id, player.timezone),
        duelCount(db, player.id),
        history(db, player.id, { limit: RECENT }),
    ]);
    return c.json<Profile>({
        player: { id: player.id, username: player.username },
        since: player.signedUpAt ?? player.createdAt,
        duels,
        modes,
        overall: overallOf(modes),
        streak,
        level,
        recent: recent.map(recentDuel),
        relation: null,
    });
});
