import { expect, test } from "@playwright/test";

import { CLOSE_CODES } from "@rally/contract/errors";
import { ProView } from "@rally/contract/purchases";
import { RoomCreated, RoomState } from "@rally/contract/room";

import {
    FAKES,
    Socket,
    advance,
    call,
    enter,
    errorCode,
    json,
    newPlayer,
    open,
    race,
    signInAgain,
    tidy,
    until,
    type Player,
} from "./rally.ts";

// Rooms (product.md 2.10): a Pro host's room of 8 by code, the room full at 8, the host passing
// on when the host leaves, a match for everyone in the room with the room's board after it, and
// a closed code refused for 7 days.

test.afterEach(tidy);

/** A closed room's code is refused for 7 days. */
const REUSE_MS = 7 * 24 * 3_600_000;

async function room(socket: Socket, test: (r: RoomState) => boolean = () => true) {
    return RoomState.parse(await socket.next("room", (m) => test(RoomState.parse(m))));
}

async function refusal(code: string, player: Player): Promise<{ reason: unknown; code: number }> {
    const socket = await Socket.open(`/v1/rooms/${code}`, player.jwt, false);
    const refused = await socket.next("refused");
    return { reason: refused.reason, code: await socket.closing() };
}

test("a Pro host's room holds 8, passes the host on and plays a match for all 8 @s2.10 @s5.5", async () => {
    const host = await newPlayer({ prefix: "host" });
    // Pro through the fakes' RevenueCat sender, as a purchase in the app reaches the Worker.
    const bought = await fetch(`${FAKES}/revenuecat/send`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "INITIAL_PURCHASE", app_user_id: host.playerId }),
    });
    expect(bought.ok).toBe(true);
    await until(
        async () => ProView.parse(await (await call("GET", "/v1/pro", { jwt: host.jwt })).json()),
        (pro) => pro.pro,
    );

    const created = await json(
        await call("POST", "/v1/rooms", {
            jwt: host.jwt,
            body: { settings: { mode: "sprint", length: { kind: "target", value: 10 } } },
        }),
        RoomCreated,
    );
    const code = created.code;
    const players = [host];
    for (let i = 0; i < 8; i++) players.push(await newPlayer({ prefix: "member" }));
    const sockets: Socket[] = [];
    for (const player of players.slice(0, 8)) {
        sockets.push(await open(`/v1/rooms/${code}`, player.jwt));
    }
    const full = await room(sockets[0] as Socket, (r) => r.members.length === 8);
    expect(full.capacity).toBe(8);
    expect(full.host).toBe(host.playerId);
    expect(await refusal(code, players[8] as Player)).toEqual({
        reason: "full",
        code: CLOSE_CODES.refused,
    });

    // Only the host changes settings; when the host leaves, the longest-present member takes over.
    sockets[1]?.send({ type: "settings", settings: { mode: "reach" } });
    expect((await sockets[1]?.next("error"))?.code).toBe("not_host");
    sockets[0]?.send({ type: "leave" });
    const passed = await room(sockets[1] as Socket, (r) => r.host !== host.playerId);
    expect(passed.host).toBe(players[1]?.playerId);
    expect(passed.members).toHaveLength(7);
    // The room keeps the size it opened with.
    expect(passed.capacity).toBe(8);

    const here = players.slice(1, 8);
    const inRoom = sockets.slice(1);
    for (const socket of inRoom.slice(1)) socket.send({ type: "ready", ready: true });
    await room(inRoom[0] as Socket, (r) => r.members.filter((m) => m.ready).length === 6);
    inRoom[0]?.send({ type: "start" });
    const started = await (inRoom[2] as Socket).next("started");
    const matchId = String(started.matchId);
    const sides = await enter(matchId, ...here);
    expect(sides.map((s) => s.seat).sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    const winner = sides[3];
    if (!winner) throw new Error("Seven players should be in the match.");
    await race(
        winner,
        0,
        10,
        sides.filter((s) => s !== winner),
    );
    const result = await winner.socket.next("result", () => true, 10_000);
    const places = (result.seats as { seat: number; place: number }[]).map((s) => s.place);
    expect(places).toHaveLength(7);
    expect(
        (result.seats as { seat: number; place: number }[]).find((s) => s.seat === winner.seat),
    ).toMatchObject({ place: 1 });

    // Back in the room for Play again, with the room's board counting the match.
    const after = await room(inRoom[0] as Socket, (r) => r.state === "lobby" && r.board.length > 0);
    expect(after.board[0]?.player.id).toBe(here[3]?.playerId);
    expect(after.board[0]?.wins).toBe(1);
});

test("a free host's room holds 4 and a closed code is refused for 7 days @s2.10", async () => {
    const host = await newPlayer({ prefix: "freehost" });
    const created = await call("POST", "/v1/rooms", {
        jwt: host.jwt,
        body: { settings: { mode: "recall" } },
    });
    const { code } = RoomCreated.parse(await created.json());
    const members = [host];
    for (let i = 0; i < 4; i++) members.push(await newPlayer({ prefix: "freemember" }));
    const sockets: Socket[] = [];
    for (const player of members.slice(0, 4)) {
        sockets.push(await open(`/v1/rooms/${code}`, player.jwt));
    }
    expect((await room(sockets[0] as Socket, (r) => r.members.length === 4)).capacity).toBe(4);
    expect((await refusal(code, members[4] as Player)).reason).toBe("full");
    // Custom question types are a Pro setting.
    const custom = await call("POST", "/v1/rooms", {
        jwt: host.jwt,
        body: { settings: { mode: "sprint", templates: [1, 2] } },
    });
    expect(await errorCode(custom)).toBe("pro_required");

    sockets[0]?.send({ type: "close" });
    expect(await sockets[2]?.next("closed")).toMatchObject({ reason: "host" });
    expect((await refusal(code, members[4] as Player)).reason).toBe("closed");
    await advance(REUSE_MS - 3_600_000);
    const later = await signInAgain(members[4] as Player);
    expect((await refusal(code, later)).reason).toBe("closed");
    const unknown = await refusal("ZZZZZZ", later);
    expect(unknown.reason).toBe("not_found");
});
