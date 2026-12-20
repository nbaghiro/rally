import { expect, test } from "@playwright/test";

import { DuelResult } from "@rally/contract/duel";
import { GhostOffer, Matched, PaceOffer } from "@rally/contract/queue";
import { ABORT_COOLDOWN_MS } from "@rally/rules/aborts";

import {
    advance,
    enter,
    live,
    newPlayer,
    open,
    pair,
    race,
    serverNow,
    sync,
    tidy,
    wait,
    type Player,
    type Side,
} from "./rally.ts";

// Matchmaking (product.md 2.2) as two real clients see it over their Player sockets: pairing,
// the window that widens with the wait, the ghost offer at 8 seconds, the pace line when no
// ghost is in range, cancelling, and the cooldown after repeated aborts.

test.afterEach(tidy);

test("pairs two live players searching the same queue @s2.2", async () => {
    const a = await newPlayer({ prefix: "pairs", ratings: { reach: 2650 } });
    const b = await newPlayer({ prefix: "pairs", ratings: { reach: 2660 } });
    const { matched } = await pair(a, b, "reach");
    const [ma, mb] = matched.map((m) => Matched.parse(m));
    expect(ma).toMatchObject({ kind: "queue", mode: "reach", rated: true });
    expect(ma?.opponent.player?.id).toBe(b.playerId);
    expect(mb?.opponent.player?.id).toBe(a.playerId);
    expect(ma?.opponent.ghost).toBe(false);
});

test("widens the rating window with the wait until a farther player is in range @s2.2", async () => {
    const a = await newPlayer({ prefix: "wide", ratings: { recall: 2300 } });
    const b = await newPlayer({ prefix: "wide", ratings: { recall: 2600 } });
    const la = await live(a);
    const lb = await live(b);
    la.send({ type: "search", mode: "recall", rated: true });
    lb.send({ type: "search", mode: "recall", rated: true });
    const searching = await la.next("searching");
    expect(searching.provisional).toBe(true);
    await lb.next("searching");
    // 300 apart: outside a new player's 150 at the start and the 190 at 8 seconds.
    await advance(7_000);
    await wait(1_500);
    expect(la.saw("matched")).toBe(false);
    // 15 points a second after the ghost offer: in range by 16 seconds.
    await advance(9_000);
    const matched = Matched.parse(await la.next("matched", () => true, 5_000));
    expect(matched.opponent.player?.id).toBe(b.playerId);
    await lb.next("matched");
});

test("offers a ghost at 8 seconds, and accepting it starts a ghost duel @s2.2 @s2.4", async () => {
    const me = await newPlayer({ prefix: "ghosty", ratings: { sprint: 1160 } });
    const socket = await live(me);
    socket.send({ type: "search", mode: "sprint", rated: true });
    await socket.next("searching");
    await advance(6_000);
    await wait(1_200);
    expect(socket.saw("ghostOffer")).toBe(false);
    await advance(2_200);
    const offer = GhostOffer.parse(await socket.next("ghostOffer", () => true, 5_000));
    expect(offer).toMatchObject({ mode: "sprint", ghost: { ghost: true, provisional: false } });
    socket.send({ type: "acceptGhost", offer: offer.offer });
    const matched = Matched.parse(await socket.next("matched"));
    expect(matched).toMatchObject({ kind: "ghost", rated: true });

    const [side] = (await enter(matched.matchId, me)) as [Side];
    await race(side, 0, 20);
    const result = DuelResult.parse(await side.socket.next("result"));
    expect(result.ghost).toBe(true);
    // A ghost duel moves the rating by half: the ghost's own rating never changes.
    const ghostSeat = result.seats.find((s) => s.seat !== side.seat);
    expect(ghostSeat?.ratingAfter).toBeNull();
    const mine = result.seats.find((s) => s.seat === side.seat);
    expect(mine?.ratingAfter).toBeGreaterThan(mine?.rating ?? Infinity);
});

test("offers the pace line at 30 seconds when no ghost is in range, and stops at 90 @s2.2", async () => {
    const me = await newPlayer({ prefix: "pacer", ratings: { sprint: 2950 } });
    const socket = await live(me);
    socket.send({ type: "search", mode: "sprint", rated: true });
    await socket.next("searching");
    await advance(9_000);
    await wait(1_200);
    expect(socket.saw("ghostOffer")).toBe(false);
    expect(socket.saw("paceOffer")).toBe(false);
    await advance(21_500);
    const pace = PaceOffer.parse(await socket.next("paceOffer", () => true, 5_000));
    expect(pace).toEqual({ type: "paceOffer", mode: "sprint", rating: 2950 });
    await advance(60_000);
    expect(await socket.next("searchStopped", () => true, 5_000)).toMatchObject({
        reason: "limit",
    });
});

test("cancels a search, and a closed socket drops it @s2.2", async () => {
    const me = await newPlayer({ prefix: "cancel", ratings: { reach: 2850 } });
    const socket = await live(me);
    socket.send({ type: "search", mode: "reach", rated: false });
    await socket.next("searching");
    socket.send({ type: "cancel" });
    expect(await socket.next("searchStopped")).toMatchObject({
        reason: "cancelled",
        retryAt: null,
    });

    // Searching again, then leaving: a second player at the same rating isn't paired with a
    // search nobody is watching.
    socket.send({ type: "search", mode: "reach", rated: false });
    await socket.next("searching");
    socket.close();
    await wait(500);
    const other = await newPlayer({ prefix: "cancel", ratings: { reach: 2850 } });
    const theirs = await live(other);
    theirs.send({ type: "search", mode: "reach", rated: false });
    await theirs.next("searching");
    await wait(1_500);
    expect(theirs.saw("matched")).toBe(false);
});

/** Pairs the two in the unrated queue and lets `quitter` abort by never opening the duel. */
async function abortBy(stayer: Player, quitter: Player): Promise<DuelResult> {
    const { matchId, la, lb } = await pair(stayer, quitter, "recall", false);
    const socket = await open(`/v1/duels/${matchId}`, stayer.jwt);
    await socket.next("snapshot");
    await sync(socket);
    await advance(14_000);
    await sync(socket);
    const result = DuelResult.parse(await socket.next("result", () => true, 5_000));
    socket.close();
    la.close();
    lb.close();
    return result;
}

test("holds a player out of the queue for 5 minutes after a third abort @s2.2 @s2.3", async () => {
    const stayer = await newPlayer({ prefix: "stayer", ratings: { recall: 2750 } });
    const quitter = await newPlayer({ prefix: "quitter", ratings: { recall: 2750 } });
    for (let i = 0; i < 3; i++) {
        const result = await abortBy(stayer, quitter);
        expect(result.ending).toBe("abort");
    }
    const socket = await live(quitter);
    socket.send({ type: "search", mode: "recall", rated: false });
    const stopped = await socket.next("searchStopped");
    expect(stopped.reason).toBe("cooldown");
    const now = await serverNow();
    expect(Number(stopped.retryAt)).toBeGreaterThan(now);
    expect(Number(stopped.retryAt)).toBeLessThanOrEqual(now + ABORT_COOLDOWN_MS);

    // The player who stayed isn't held back.
    const theirs = await live(stayer);
    theirs.send({ type: "search", mode: "recall", rated: false });
    await theirs.next("searching");
    theirs.send({ type: "cancel" });

    await advance(ABORT_COOLDOWN_MS + 1_000);
    socket.send({ type: "search", mode: "recall", rated: false });
    await socket.next("searching");
    socket.send({ type: "cancel" });
});
