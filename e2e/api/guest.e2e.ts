import { expect, test } from "@playwright/test";

import { Me, SignedUp } from "@rally/contract/account";
import { DuelResult } from "@rally/contract/duel";
import { HistoryPage } from "@rally/contract/history";
import { Profile } from "@rally/contract/profile";
import { GhostOffer, PaceOffer } from "@rally/contract/queue";

import {
    call,
    enter,
    errorCode,
    freshEmail,
    json,
    live,
    mailTo,
    newGuest,
    race,
    rows,
    signInByEmail,
    tidy,
    uniqueName,
    type Side,
} from "./rally.ts";

// A first run without an account (product.md 1.3): a guest token, a ghost duel offered at once,
// the result, then Save your rating, which signs up by email code and moves the guest's duel
// into the new account as its first rated game (1.4).

test.afterEach(tidy);

test("a guest races a ghost first, then signs up and keeps the result @s1.3 @s1.4 @s2.2 @s2.8", async () => {
    const guest = await newGuest();
    const me = await json(await call("GET", "/v1/me", { jwt: guest.jwt }), Me);
    expect(me).toMatchObject({ id: guest.playerId, guest: true, username: null, email: null });

    const socket = await live(guest);
    socket.send({ type: "search", mode: "sprint", rated: true });
    expect((await socket.next("error")).code).toBe("account_required");
    socket.send({ type: "search", mode: "sprint", rated: false });
    await socket.next("searching");
    const offer = GhostOffer.parse(await socket.next("ghostOffer", () => true, 5_000));
    expect(offer.ghost.ghost).toBe(true);
    socket.send({ type: "acceptGhost", offer: offer.offer });
    const matched = await socket.next("matched");
    expect(matched).toMatchObject({ kind: "ghost", rated: false, mode: "sprint" });
    const matchId = String(matched.matchId);

    const [side] = (await enter(matchId, guest)) as [Side];
    await race(side, 0, 20);
    const result = DuelResult.parse(await side.socket.next("result"));
    expect(result.ghost).toBe(true);
    expect(result.seats.find((s) => s.seat === side.seat)).toMatchObject({ result: 1 });
    await side.socket.next("saved", () => true, 15_000);
    socket.close();

    // Save your rating: sign up by email with the guest token, which merges the guest.
    const email = freshEmail("saver");
    const session = await signInByEmail(email, guest.jwt);
    expect(session.needsProfile).toBe(true);
    const username = uniqueName("saver");
    const signedUp = await json(
        await call("POST", "/v1/auth/sign-up", {
            jwt: session.jwt,
            body: {
                session: session.session,
                born: "1995-04",
                username,
                timezone: "Europe/London",
                guest: guest.jwt,
            },
        }),
        SignedUp,
    );
    expect(signedUp.merged).toBe(true);
    expect(signedUp.me).toMatchObject({ username, email, guest: false, methods: ["email"] });
    const welcome = await mailTo(email, (m) => !/code/i.test(m.subject));
    expect(welcome.text).toContain(username);

    // The guest is gone and its ghost duel is the account's first rated Sprint.
    expect(await errorCode(await call("GET", "/v1/me", { jwt: guest.jwt }))).toBe("not_found");
    const [seat] = await rows(
        `select s.player_id, m.rated, s.rating_after from seats s join matches m on m.id = s.match_id
            where s.match_id = $1 and s.player_id is not null`,
        [matchId],
    );
    expect(seat?.player_id).toBe(session.playerId);
    expect(seat?.rated).toBe(true);
    const profile = await json(await call("GET", "/v1/players/me", { jwt: session.jwt }), Profile);
    const sprint = profile.modes.find((m) => m.mode === "sprint");
    expect(sprint?.games).toBe(1);
    expect(sprint?.rating).toBeCloseTo(Number(seat?.rating_after), 6);
    expect(sprint?.provisional).toBe(true);
    const history = await json(await call("GET", "/v1/history", { jwt: session.jwt }), HistoryPage);
    expect(history.items.map((h) => h.matchId)).toEqual([matchId]);
    expect(history.items[0]).toMatchObject({ ghost: true, result: "won", kind: "ghost" });
});

test("a guest with no ghost in range is offered the pace line as practice @s1.3 @s2.2", async () => {
    const guest = await newGuest();
    const socket = await live(guest);
    // Reach has no recorded runs in the test pool, so there is no ghost to race.
    socket.send({ type: "search", mode: "reach", rated: false });
    await socket.next("searching");
    const pace = PaceOffer.parse(await socket.next("paceOffer", () => true, 5_000));
    expect(pace).toEqual({ type: "paceOffer", mode: "reach", rating: 1200 });
    expect(socket.saw("ghostOffer")).toBe(false);

    // The pace line runs on the device and is stored as practice, not as a duel.
    const drill = {
        id: crypto.randomUUID(),
        mode: "reach",
        template: null,
        startedAt: new Date().toISOString(),
        ms: [21_000, null, 30_500],
    };
    const stored = await call("POST", "/v1/drills", { jwt: guest.jwt, body: { drills: [drill] } });
    expect(await stored.json()).toEqual({ stored: 1 });
    const history = await json(await call("GET", "/v1/history", { jwt: guest.jwt }), HistoryPage);
    expect(history.items).toEqual([]);
    socket.send({ type: "cancel" });
    expect(await socket.next("searchStopped")).toMatchObject({ reason: "cancelled" });
});
