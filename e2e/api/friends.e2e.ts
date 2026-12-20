import { expect, test } from "@playwright/test";

import { Blocks, Friends } from "@rally/contract/friends";
import { Leaderboard } from "@rally/contract/leaderboard";
import { Profile } from "@rally/contract/profile";

import {
    advance,
    call,
    errorCode,
    json,
    live,
    newPlayer,
    place,
    tidy,
    wait,
    type Player,
} from "./rally.ts";

// Friends and blocks (product.md 4.1) between two accounts: a request by username, accepting it,
// presence on the Player socket, the friends board, removing, and a block that hides each from
// the other and keeps them out of each other's matches.

test.afterEach(tidy);

async function friends(player: Player): Promise<Friends> {
    return json(await call("GET", "/v1/friends", { jwt: player.jwt }), Friends);
}

test("asks by username, accepts, sees the friend online and on the friends board, then removes @s4.1 @s3.3", async () => {
    const a = await newPlayer({ prefix: "frienda" });
    const b = await newPlayer({ prefix: "friendb" });
    const filler = await newPlayer({ prefix: "filler" });
    await place(a.playerId, filler.playerId, 1720);
    await place(b.playerId, filler.playerId, 1760);
    const la = await live(a);

    const ask = await call("POST", "/v1/friends", { jwt: a.jwt, body: { username: b.username } });
    expect(ask.status).toBe(204);
    expect((await friends(a)).requests).toEqual([
        expect.objectContaining({
            player: { id: b.playerId, username: b.username },
            direction: "out",
        }),
    ]);
    expect((await friends(b)).requests).toEqual([
        expect.objectContaining({
            player: { id: a.playerId, username: a.username },
            direction: "in",
        }),
    ]);
    const asked = await json(
        await call("GET", `/v1/players/${a.username}`, { jwt: b.jwt }),
        Profile,
    );
    expect(asked.relation?.friend).toBe("asking");

    const lb = await live(b);
    const accepted = await call("POST", `/v1/friends/${a.playerId}/accept`, {
        jwt: b.jwt,
        body: {},
    });
    expect(accepted.status).toBe(200);
    expect((await la.next("presence", (m) => m.playerId === b.playerId)).online).toBe(true);
    expect((await friends(a)).friends.map((f) => f.player.id)).toEqual([b.playerId]);
    expect(
        await errorCode(
            await call("POST", "/v1/friends", { jwt: a.jwt, body: { playerId: b.playerId } }),
        ),
    ).toBe("already_friends");

    const board = await json(
        await call("GET", "/v1/leaderboards/sprint?scope=friends", { jwt: a.jwt }),
        Leaderboard,
    );
    expect(board.rows.map((r) => r.player.id)).toEqual([b.playerId, a.playerId]);
    expect(board.you?.rank).toBe(2);

    lb.close();
    expect((await la.next("presence", (m) => m.playerId === b.playerId && !m.online)).online).toBe(
        false,
    );
    const removed = await call("DELETE", `/v1/friends/${b.playerId}`, { jwt: a.jwt });
    expect(removed.status).toBe(204);
    expect((await friends(b)).friends).toEqual([]);
});

test("finds by username only players who allow it; a shared link still works @s4.1 @s5.1", async () => {
    const a = await newPlayer({ prefix: "seeker" });
    const shy = await newPlayer({ prefix: "shy" });
    const off = await call("PATCH", "/v1/me", {
        jwt: shy.jwt,
        body: { settings: { privacy: { findable: false } } },
    });
    expect(off.status).toBe(200);
    const byName = await call("POST", "/v1/friends", {
        jwt: a.jwt,
        body: { username: shy.username },
    });
    expect(await errorCode(byName)).toBe("not_found");
    const byLink = await call("POST", "/v1/friends", {
        jwt: a.jwt,
        body: { playerId: shy.playerId },
    });
    expect(byLink.status).toBe(204);
    const declined = await call("DELETE", `/v1/friends/${a.playerId}`, { jwt: shy.jwt });
    expect(declined.status).toBe(204);
    expect((await friends(a)).requests).toEqual([]);
});

test("a block hides each player from the other and refuses pairing them @s4.1 @s2.2", async () => {
    const a = await newPlayer({ prefix: "blocker", ratings: { reach: 2780 } });
    const b = await newPlayer({ prefix: "blocked", ratings: { reach: 2780 } });
    await call("POST", "/v1/friends", { jwt: a.jwt, body: { playerId: b.playerId } });
    await call("POST", `/v1/friends/${a.playerId}/accept`, { jwt: b.jwt, body: {} });

    const block = await call("POST", "/v1/blocks", { jwt: a.jwt, body: { playerId: b.playerId } });
    expect(block.status).toBe(204);
    expect((await friends(b)).friends).toEqual([]);
    const blocks = await json(await call("GET", "/v1/blocks", { jwt: a.jwt }), Blocks);
    expect(blocks.blocks.map((x) => x.player.id)).toEqual([b.playerId]);
    // Blocking is quiet: the other player only finds that the name isn't there.
    for (const [from, to] of [
        [b, a],
        [a, b],
    ] as const) {
        const seen = await call("GET", `/v1/players/${to.username}`, { jwt: from.jwt });
        expect(await errorCode(seen)).toBe("not_found");
    }
    const asked = await call("POST", "/v1/friends", { jwt: b.jwt, body: { username: a.username } });
    expect(await errorCode(asked)).toBe("not_found");

    const la = await live(a);
    const lb = await live(b);
    la.send({ type: "search", mode: "reach", rated: false });
    lb.send({ type: "search", mode: "reach", rated: false });
    await la.next("searching");
    await lb.next("searching");
    await advance(20_000);
    await wait(1_500);
    expect(la.saw("matched")).toBe(false);
    expect(lb.saw("matched")).toBe(false);
    la.send({ type: "cancel" });
    lb.send({ type: "cancel" });

    const unblock = await call("DELETE", `/v1/blocks/${b.playerId}`, { jwt: a.jwt });
    expect(unblock.status).toBe(204);
    const again = await call("POST", "/v1/friends", { jwt: b.jwt, body: { username: a.username } });
    expect(again.status).toBe(204);
});
