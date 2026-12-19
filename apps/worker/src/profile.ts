// The lobby (`GET /v1/lobby`) and the player's own profile (`GET /v1/players/me`). Every number
// is computed on read in progress.ts; the pending challenges come from the player's object.
import { Hono } from "hono";

import type { Lobby, Profile } from "@rally/contract/profile";
import { firstDay, playFor } from "@rally/db/daily";
import { Settings } from "@rally/contract/account";
import { blockedWith, friendship } from "@rally/db/friends";
import { duelCount, headToHead, history } from "@rally/db/matches";
import { isGuest, playerById, playerByUsername, type Player } from "@rally/db/players";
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

/**
 * Another player's profile: their record, the streak length without the calendar, the
 * head-to-head with you, and whether you can challenge them. A player who has blocked you, or
 * whom you blocked, isn't found, and a player who isn't findable by username is found only by
 * their friends.
 */
profile.get("/v1/players/:username", async (c) => {
    const me = await identify(c, "GET /v1/players/:username");
    const db = database(c.env);
    const at = now();
    const other = await playerByUsername(db, c.req.param("username"));
    if (!other || other.deletedAt || isGuest(other)) throw new ApiError("not_found");
    const [blocked, relation] = await Promise.all([
        blockedWith(db, me.playerId),
        friendship(db, me.playerId, other.id),
    ]);
    const settings = Settings.parse(other.settings);
    if (blocked.includes(other.id)) throw new ApiError("not_found");
    const self = other.id === me.playerId;
    if (!self && !settings.privacy.findable && relation === "none") {
        throw new ApiError("not_found");
    }
    const [modes, streak, level, duels, recent, record] = await Promise.all([
        modesFor(db, other.id, at),
        streakFor(db, other.id, other.timezone, at),
        levelFor(db, other.id, other.timezone),
        duelCount(db, other.id),
        history(db, other.id, { limit: RECENT }),
        headToHead(db, me.playerId, other.id),
    ]);
    const who = settings.privacy.challenges;
    return c.json<Profile>({
        player: { id: other.id, username: other.username },
        since: other.signedUpAt ?? other.createdAt,
        duels,
        modes,
        overall: overallOf(modes),
        streak: { current: streak.current },
        level,
        recent: recent.map(recentDuel),
        relation: self
            ? null
            : {
                  friend: relation,
                  headToHead: record,
                  canChallenge: who === "everyone" || (who === "friends" && relation === "friends"),
              },
    });
});
