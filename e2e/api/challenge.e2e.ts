import { expect, test } from "@playwright/test";

import { IncomingChallenge } from "@rally/contract/player";
import { Matched } from "@rally/contract/queue";
import { Lobby } from "@rally/contract/profile";

import {
    advance,
    call,
    enter,
    json,
    live,
    newPlayer,
    playedRated,
    race,
    tidy,
    type Player,
    type Side,
} from "./rally.ts";

// Challenging a friend (product.md 2.10) over the two players' Player sockets: accepting starts
// a friend duel, declining and expiry close it on both sides, and a rated challenge stops at the
// pair's three rated games a day.

test.afterEach(tidy);

async function friends(): Promise<[Player, Player]> {
    const a = await newPlayer({ prefix: "chall" });
    const b = await newPlayer({ prefix: "chall" });
    await call("POST", "/v1/friends", { jwt: a.jwt, body: { playerId: b.playerId } });
    await call("POST", `/v1/friends/${a.playerId}/accept`, { jwt: b.jwt, body: {} });
    return [a, b];
}

test("a challenge accepted starts a friend duel for both @s2.10 @s4.1", async () => {
    const [a, b] = await friends();
    const la = await live(a);
    const lb = await live(b);
    la.send({ type: "challenge", to: b.playerId, mode: "sprint", rated: false });
    const sent = await la.next("challengeSent");
    const incoming = IncomingChallenge.parse((await lb.next("challenge")).challenge);
    expect(incoming).toMatchObject({
        id: sent.id,
        from: { id: a.playerId, username: a.username },
        mode: "sprint",
        rated: false,
    });
    const lobby = await json(await call("GET", "/v1/lobby", { jwt: b.jwt }), Lobby);
    expect(lobby.pendingChallenges).toBe(1);

    lb.send({ type: "answerChallenge", id: incoming.id, accept: true });
    expect(await la.next("challengeClosed")).toMatchObject({ id: sent.id, reason: "accepted" });
    const [ma, mb] = [
        Matched.parse(await la.next("matched")),
        Matched.parse(await lb.next("matched")),
    ];
    expect(ma).toMatchObject({ kind: "friend", rated: false, mode: "sprint" });
    expect(mb.matchId).toBe(ma.matchId);

    const [sa, sb] = (await enter(ma.matchId, a, b)) as [Side, Side];
    // While a player is in a duel, a new challenge to them is refused as busy.
    const c = await newPlayer({ prefix: "chall" });
    const lc = await live(c);
    lc.send({ type: "challenge", to: a.playerId, mode: "reach", rated: false });
    expect((await lc.next("error")).code).toBe("in_duel");
    await race(sb, 0, 20, [sa]);
    const result = await sa.socket.next("result");
    expect(result.ending).toBe("finished");
    expect(result.seats).toEqual(
        expect.arrayContaining([expect.objectContaining({ seat: sb.seat, result: 1 })]),
    );
});

test("a declined challenge closes on both sides @s2.10", async () => {
    const [a, b] = await friends();
    const la = await live(a);
    const lb = await live(b);
    la.send({ type: "challenge", to: b.playerId, mode: "recall", rated: false });
    const sent = await la.next("challengeSent");
    await lb.next("challenge");
    lb.send({ type: "answerChallenge", id: String(sent.id), accept: false });
    expect(await la.next("challengeClosed")).toMatchObject({ id: sent.id, reason: "declined" });
    expect(await lb.next("challengeClosed")).toMatchObject({ id: sent.id, reason: "declined" });
    expect(la.saw("matched")).toBe(false);
});

test("a challenge expires after 60 seconds @s2.10", async () => {
    const [a, b] = await friends();
    const la = await live(a);
    la.send({ type: "challenge", to: b.playerId, mode: "sprint", rated: false });
    const sent = await la.next("challengeSent");
    expect(Number(sent.expiresAt)).toBeGreaterThan(Date.now() + 55_000);
    await advance(61_000);
    // Opening the app after the minute: the challenge is gone, and answering it is too late.
    const lb = await live(b);
    const hello = lb.all.find((m) => m.type === "hello");
    expect(hello?.challenges).toEqual([]);
    lb.send({ type: "answerChallenge", id: String(sent.id), accept: true });
    expect((await lb.next("error")).code).toBe("challenge_expired");
    la.close();
    const again = await live(a);
    const mine = again.all.find((m) => m.type === "hello");
    expect(mine?.outgoing).toBeNull();
});

test("a rated challenge stops at three rated games a day between the pair @s2.10 @s2.2", async () => {
    const [a, b] = await friends();
    await playedRated(a.playerId, b.playerId, 3);
    const la = await live(a);
    la.send({ type: "challenge", to: b.playerId, mode: "sprint", rated: true });
    expect((await la.next("error")).code).toBe("rated_limit");
    la.send({ type: "challenge", to: b.playerId, mode: "sprint", rated: false });
    await la.next("challengeSent");
});
