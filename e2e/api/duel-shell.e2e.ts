import { expect, test } from "@playwright/test";

import { DuelResult, DuelSnapshot, SprintAck } from "@rally/contract/duel";
import { CLOSE_CODES } from "@rally/contract/errors";

import {
    answer,
    enter,
    newPlayer,
    open,
    pair,
    race,
    rows,
    Side,
    tick,
    tidy,
    type Player,
} from "./rally.ts";

// The live duel shell (product.md 2.3) between two scripted players: the wrong-answer lock,
// presence and the reconnect strip with a snapshot, forfeit after 20 seconds away, resign, and
// a void after repeated protocol violations.

test.afterEach(tidy);

let rating = 2000;

async function duel(): Promise<{ a: Player; b: Player; matchId: string; sa: Side; sb: Side }> {
    rating += 7;
    const a = await newPlayer({ prefix: "shella", ratings: { sprint: rating } });
    const b = await newPlayer({ prefix: "shellb", ratings: { sprint: rating } });
    const { matchId } = await pair(a, b, "sprint");
    const [sa, sb] = (await enter(matchId, a, b)) as [Side, Side];
    return { a, b, matchId, sa, sb };
}

test("locks a player after a wrong answer and counts a miss after three @s2.3 @s2.4", async () => {
    const { sa, sb } = await duel();
    const wrong = SprintAck.parse(await answer(sa, 0, { right: false, others: [sb] }));
    expect(wrong.outcome).toBe("wrong");
    expect(wrong.lockedUntil).not.toBeNull();
    const q = sa.question(0);
    sa.socket.send({ type: "answer", idx: 0, value: q.answer, elapsed: 10, firstKey: 5, keys: [] });
    expect((await sa.socket.next("ack", (m) => m.idx === 0)).outcome).toBe("locked");
    // The question shows again when the lock ends, so the time counts from then.
    const again = { right: false, ms: 1_200, elapsed: 150, others: [sb] };
    expect((await answer(sa, 0, again)).outcome).toBe("wrong");
    const missed = await answer(sa, 0, again);
    expect(missed.outcome).toBe("missed");
    // After the miss the next question is the one to answer, and the score didn't move.
    expect(missed.score).toBe(0);
    const next = await answer(sa, 1, { ms: 1_500, elapsed: 400, others: [sb] });
    expect(next.outcome).toBe("correct");
});

test("reconnects with a snapshot, replacing the older socket @s2.3", async () => {
    const { a, matchId, sa, sb } = await duel();
    await race(sa, 0, 2, [sb]);
    sb.socket.close();
    await sa.socket.next("presence", (m) => m.seat === sb.seat && m.connected === false);
    await tick(5_000, sa);

    const again = await open(`/v1/duels/${matchId}`, a.jwt);
    const snapshot = DuelSnapshot.parse(await again.next("snapshot"));
    expect(snapshot.phase).toBe("playing");
    expect(snapshot.sprint?.idx).toBe(2);
    expect(snapshot.connected[sb.seat]).toBe(false);
    expect(await sa.socket.closing()).toBe(CLOSE_CODES.replaced);

    const back = new Side(again, snapshot.you);
    expect((await answer(back, 2)).outcome).toBe("correct");
});

test("forfeits a player away for 20 seconds after answering @s2.3", async () => {
    const { b, matchId, sa, sb } = await duel();
    await race(sa, 0, 2, [sb]);
    await race(sb, 0, 1, [sa]);
    sb.socket.close();
    const away = await sa.socket.next("presence", (m) => m.seat === sb.seat && !m.connected);
    expect(away.connected).toBe(false);

    // Back within the time keeps the match going; the time away adds up.
    await tick(8_000, sa);
    const again = await open(`/v1/duels/${matchId}`, b.jwt);
    await again.next("snapshot");
    const back = await sa.socket.next(
        "presence",
        (m) => m.seat === sb.seat && m.connected === true && Number(m.awayMs) > 0,
    );
    expect(Number(back.awayMs)).toBeGreaterThanOrEqual(8_000);
    again.close();
    await sa.socket.next("presence", (m) => m.seat === sb.seat && m.connected === false);
    await tick(12_500, sa);
    const result = DuelResult.parse(await sa.socket.next("result", () => true, 5_000));
    expect(result.ending).toBe("forfeit");
    expect(result.seats.find((s) => s.seat === sa.seat)?.result).toBe(1);
    expect(result.seats.find((s) => s.seat === sb.seat)?.result).toBe(0);
    await sa.socket.next("saved", () => true, 15_000);
    const [match] = await rows("select ending from matches where id = $1", [matchId]);
    expect(match?.ending).toBe("forfeit");
});

test("ends on resign, with the resigning player losing @s2.3", async () => {
    const { sa, sb } = await duel();
    await race(sa, 0, 1, [sb]);
    sb.socket.send({ type: "resign" });
    const result = DuelResult.parse(await sa.socket.next("result"));
    expect(result.ending).toBe("resign");
    expect(result.seats.find((s) => s.seat === sb.seat)?.result).toBe(0);
    expect(result.seats.find((s) => s.seat === sa.seat)?.result).toBe(1);
});

test("voids the match after repeated protocol violations @s2.3 @s2.8", async () => {
    const { matchId, sa, sb } = await duel();
    for (let i = 0; i < 5; i++) {
        sb.socket.send({ type: "answer", idx: 99, value: 1, elapsed: 5, firstKey: 3, keys: [] });
    }
    const error = await sb.socket.next("error");
    expect(error.code).toBe("protocol_violation");
    const result = DuelResult.parse(await sa.socket.next("result"));
    expect(result.ending).toBe("void");
    // A void moves nobody's rating.
    for (const seat of result.seats) expect(seat.ratingAfter).toBeNull();
    await sa.socket.next("saved", () => true, 15_000);
    const [match] = await rows("select ending from matches where id = $1", [matchId]);
    expect(match?.ending).toBe("void");
});
