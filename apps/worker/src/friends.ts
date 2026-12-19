// Friends and blocks (product.md 4.1): mutual requests found by exact username, a profile link or
// a QR code, up to 500 friends, and blocks that end any friendship without telling the other
// player. Requests and acceptances are pushed at once. Each change tells both players' `Player`
// objects, so presence follows the new friend list.
import { Hono, type Context } from "hono";

import { MAX_FRIENDS, type FriendAsk, type Friends } from "@rally/contract/friends";
import { Settings } from "@rally/contract/account";
import { PlayerId } from "@rally/contract/primitives";
import type { Driver } from "@rally/db/driver";
import {
    acceptFriend,
    askFriend,
    block,
    blockedWith,
    blocksOf,
    friendCount,
    friendsOf,
    friendship,
    removeFriend,
    unblock,
} from "@rally/db/friends";
import { isGuest, playerById, playerByUsername, type Player } from "@rally/db/players";
import { daysForMany, outages } from "@rally/db/progress";

import { ApiError, identify, parsed, type App } from "./api.ts";
import { iso, now } from "./clock.ts";
import { database } from "./database.ts";
import type { Env } from "./env.ts";
import { streakView } from "./progress.ts";
import { expectSocial } from "./safety.ts";
import { friendAcceptedPush, friendRequestPush, sendPush } from "./push.ts";

/** Whether a player may be found by their exact username: their privacy setting allows it. */
export function findable(player: Player): boolean {
    return Settings.parse(player.settings).privacy.findable;
}

/** A player another can see: signed up, not deleted, and no block either way. */
async function visible(db: Driver, me: string, other: Player | null): Promise<Player | null> {
    if (!other || other.id === me || other.deletedAt || isGuest(other)) return null;
    if ((await blockedWith(db, me)).includes(other.id)) return null;
    return other;
}

/** Both players' objects reread their friends, so presence starts or stops at once. */
async function refreshPresence(env: Env, ids: readonly string[]): Promise<void> {
    await Promise.allSettled(ids.map((id) => env.PLAYER.getByName(id).refreshFriends()));
}

function pathId(c: Context<App>): string {
    const id = PlayerId.safeParse(c.req.param("playerId"));
    if (!id.success) throw new ApiError("not_found", "No such player.");
    return id.data;
}

export const friends = new Hono<App>();

friends.get("/v1/friends", async (c) => {
    const me = await identify(c, "GET /v1/friends");
    const db = database(c.env);
    const at = now();
    const all = await friendsOf(db, me.playerId);
    const accepted = all.filter((f) => f.state === "friends").slice(0, MAX_FRIENDS);
    const [days, down] = await Promise.all([
        daysForMany(
            db,
            accepted.map((f) => f.playerId),
        ),
        outages(db),
    ]);
    return c.json<Friends>({
        friends: accepted.map((f) => ({
            player: { id: f.playerId, username: f.username },
            streak: streakView(days.get(f.playerId) ?? [], down, f.timezone, at).current,
            since: f.since,
        })),
        requests: all
            .filter((f) => f.state !== "friends")
            .map((f) => ({
                player: { id: f.playerId, username: f.username },
                direction: f.state === "asking" ? ("in" as const) : ("out" as const),
                askedAt: f.since,
            })),
    });
});

friends.post("/v1/friends", async (c) => {
    const me = await identify(c, "POST /v1/friends");
    const input = await parsed<FriendAsk>(c, "POST /v1/friends");
    const db = database(c.env);
    await expectSocial(db, me.playerId);
    const at = now();
    const byName = "username" in input;
    const found = byName
        ? await playerByUsername(db, input.username)
        : await playerById(db, input.playerId);
    const other = await visible(db, me.playerId, found);
    // A name search only finds players who allow it; a link or QR code was shared on purpose.
    if (!other || (byName && !findable(other))) {
        throw new ApiError("not_found", "No player with that username.");
    }
    const before = await friendship(db, me.playerId, other.id);
    if (before === "friends") throw new ApiError("already_friends");
    if (before === "asked") return c.body(null, 204);
    const [mine, theirs] = await Promise.all([
        friendCount(db, me.playerId),
        friendCount(db, other.id),
    ]);
    if (mine >= MAX_FRIENDS || theirs >= MAX_FRIENDS) throw new ApiError("friend_limit");
    try {
        await db.transaction(askFriend(me.playerId, other.id, iso(at)));
    } catch (error) {
        if (String(error).includes("blocked")) {
            throw new ApiError("not_found", "No player with that username.");
        }
        throw error;
    }
    const self = await playerById(db, me.playerId);
    if (before === "asking") {
        await refreshPresence(c.env, [me.playerId, other.id]);
        await sendPush(c.env, db, friendAcceptedPush(other.id, self?.username ?? null), at);
    } else {
        await sendPush(c.env, db, friendRequestPush(other.id, self?.username ?? null), at);
    }
    return c.body(null, 204);
});

friends.post("/v1/friends/:playerId/accept", async (c) => {
    const me = await identify(c, "POST /v1/friends/:playerId/accept");
    const asker = pathId(c);
    const db = database(c.env);
    const at = now();
    if ((await friendship(db, me.playerId, asker)) === "friends") {
        throw new ApiError("already_friends");
    }
    const [mine, theirs] = await Promise.all([
        friendCount(db, me.playerId),
        friendCount(db, asker),
    ]);
    if (mine >= MAX_FRIENDS || theirs >= MAX_FRIENDS) throw new ApiError("friend_limit");
    const { rowCount } = await db.query(acceptFriend(me.playerId, asker, iso(at)));
    if (rowCount === 0) throw new ApiError("request_not_found");
    const [self, other] = await Promise.all([playerById(db, me.playerId), playerById(db, asker)]);
    await refreshPresence(c.env, [me.playerId, asker]);
    await sendPush(c.env, db, friendAcceptedPush(asker, self?.username ?? null), at);
    const [days, down] = await Promise.all([daysForMany(db, [asker]), outages(db)]);
    return c.json({
        friend: {
            player: { id: asker, username: other?.username ?? null },
            streak: streakView(days.get(asker) ?? [], down, other?.timezone ?? "UTC", at).current,
            since: iso(at),
        },
    });
});

friends.delete("/v1/friends/:playerId", async (c) => {
    const me = await identify(c, "DELETE /v1/friends/:playerId");
    const other = pathId(c);
    const db = database(c.env);
    await db.query(removeFriend(me.playerId, other));
    await refreshPresence(c.env, [me.playerId, other]);
    return c.body(null, 204);
});

friends.get("/v1/blocks", async (c) => {
    const me = await identify(c, "GET /v1/blocks");
    const list = await blocksOf(database(c.env), me.playerId);
    return c.json({
        blocks: list.map((b) => ({ player: { id: b.playerId, username: b.username }, at: b.at })),
    });
});

friends.post("/v1/blocks", async (c) => {
    const me = await identify(c, "POST /v1/blocks");
    const { playerId } = await parsed<{ playerId: string }>(c, "POST /v1/blocks");
    if (playerId === me.playerId) throw new ApiError("bad_request", "You can't block yourself.");
    const db = database(c.env);
    const other = await playerById(db, playerId);
    if (!other) throw new ApiError("not_found", "No such player.");
    await db.transaction(block(me.playerId, playerId, iso()));
    await refreshPresence(c.env, [me.playerId, playerId]);
    return c.body(null, 204);
});

friends.delete("/v1/blocks/:playerId", async (c) => {
    const me = await identify(c, "DELETE /v1/blocks/:playerId");
    await database(c.env).query(unblock(me.playerId, pathId(c)));
    return c.body(null, 204);
});
