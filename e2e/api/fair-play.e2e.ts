import { expect, test } from "@playwright/test";

import { AdminReport } from "@rally/contract/admin";
import { FairPlay } from "@rally/contract/reports";
import { addSanction } from "@rally/db/safety";
import { HOLD_NOISE } from "@rally/rules/suspicion";

import {
    advance,
    asStaff,
    call,
    database,
    errorCode,
    json,
    live,
    newPlayer,
    newStaff,
    pair,
    place,
    pushesTo,
    resetClock,
    rows,
    runJob,
    sprintWin,
    tidy,
    wait,
    withPushToken,
    type Player,
} from "./rally.ts";

// Fair play (product.md 5.3, 5.4) from the players' side: reports with their limit and outcome,
// and a bot that types instantly in an even rhythm. The nightly job holds it without telling it,
// after which it is paired only with other held players and ghosts.

test.afterEach(tidy);

async function fairPlay(player: Player): Promise<FairPlay> {
    return json(await call("GET", "/v1/fair-play", { jwt: player.jwt }), FairPlay);
}

async function report(from: Player, body: Record<string, unknown>) {
    return call("POST", "/v1/reports", { jwt: from.jwt, body });
}

async function held(playerId: string): Promise<boolean> {
    const found = await rows(
        "select 1 from sanctions where player_id = $1 and type = 'hold' and ends_at is null",
        [playerId],
    );
    return found.length > 0;
}

test("a report is filed once, ten a day, and the reporter hears the outcome @s5.3 @s4.2", async () => {
    const me = await newPlayer({ prefix: "reporter" });
    const token = await withPushToken(me);
    const subjects: Player[] = [];
    for (let i = 0; i < 11; i++) subjects.push(await newPlayer({ prefix: `subject${i}` }));
    const [first] = subjects as [Player];

    const filed = await report(me, { subjectId: first.playerId, reason: "username" });
    const { id } = (await filed.json()) as { id: string };
    const again = await report(me, { subjectId: first.playerId, reason: "username" });
    expect(((await again.json()) as { id: string }).id).toBe(id);
    expect(await errorCode(await report(me, { subjectId: first.playerId, reason: "other" }))).toBe(
        "bad_request",
    );
    expect(
        await errorCode(await report(me, { subjectId: me.playerId, reason: "harassment" })),
    ).toBe("bad_request");
    for (const subject of subjects.slice(1, 10)) {
        expect(
            (await report(me, { subjectId: subject.playerId, reason: "harassment" })).status,
        ).toBe(200);
    }
    const eleventh = await report(me, {
        subjectId: (subjects[10] as Player).playerId,
        reason: "harassment",
    });
    expect(await errorCode(eleventh)).toBe("report_limit");
    expect((await fairPlay(me)).reports).toHaveLength(10);

    const staff = await newStaff("moderator");
    const closed = await json(
        await asStaff(staff, "POST", `/v1/admin/reports/${id}/close`, {
            outcome: "upheld",
            reason: "Name breaks the username rules.",
        }),
        AdminReport,
    );
    expect(closed).toMatchObject({ status: "closed", outcome: "upheld", staff: staff.email });
    const told = (await pushesTo(token))[0];
    expect(told).toMatchObject({
        title: "Your report was reviewed",
        data: { url: "rally:///fair-play", category: "report" },
    });
    const view = await fairPlay(me);
    expect(view.reports.find((r) => r.id === id)?.closed).toBe(true);
    // The outcome itself isn't shared with the reporter.
    expect(JSON.stringify(view)).not.toContain("upheld");
    // Without staff sign-in the queue is closed.
    expect((await call("GET", "/v1/admin/reports")).status).toBe(401);
});

test("a bot is held by the nightly job, never told, and paired only with held players and ghosts @s5.4 @s2.2 @s5.3", async () => {
    // Ratings no other suite uses, so the queue holds only these players.
    const rating = 2510;
    const bot = await newPlayer({ prefix: "bot", ratings: { sprint: rating } });
    for (let i = 0; i < 4; i++) {
        const rival = await newPlayer({ prefix: `botrival${i}`, ratings: { sprint: rating } });
        await sprintWin(bot, rival, true);
    }
    const scores = await rows(
        "select suspicion from seats where player_id = $1 and suspicion is not null",
        [bot.playerId],
    );
    expect(scores).toHaveLength(4);
    for (const s of scores) expect(Number(s.suspicion)).toBeGreaterThan(HOLD_NOISE);
    expect(await held(bot.playerId)).toBe(false);

    // The duels moved the dev clock on; the hold has to start by the database's own clock.
    await resetClock();
    const steps = await runJob("nightly");
    expect(steps).toContain("refreshed floors");
    expect(await held(bot.playerId)).toBe(true);
    // Nothing tells the bot it is held.
    expect((await fairPlay(bot)).notices).toEqual([]);

    // A fair player at the same rating isn't paired with it, and the bot is offered a ghost from
    // a placed player's recorded games.
    const source = await newPlayer({ prefix: "ghostsource" });
    await place(source.playerId, (await newPlayer({ prefix: "ghostfiller" })).playerId, rating);
    await runJob("ghosts");
    const fair = await newPlayer({ prefix: "fair", ratings: { sprint: rating } });
    const [lb, lf] = [await live(bot), await live(fair)];
    lb.send({ type: "search", mode: "sprint", rated: true });
    lf.send({ type: "search", mode: "sprint", rated: true });
    await lb.next("searching");
    await advance(8_500);
    const offer = await lb.next("ghostOffer", () => true, 5_000);
    expect(offer.mode).toBe("sprint");
    expect(lb.saw("matched")).toBe(false);
    expect(lf.saw("matched")).toBe(false);
    lb.send({ type: "cancel" });
    lf.send({ type: "cancel" });
    await wait(300);
    lb.close();
    lf.close();

    // Another held player is a fair match.
    const other = await newPlayer({ prefix: "heldtoo", ratings: { sprint: rating } });
    await database().query(
        addSanction({
            playerId: other.playerId,
            type: "hold",
            startsAt: new Date().toISOString(),
            endsAt: null,
            reason: "Fair-play score over the hold threshold",
            staff: null,
        }),
    );
    const paired = await pair(bot, other, "sprint");
    expect(paired.matchId).toBeTruthy();
    paired.la.close();
    paired.lb.close();
});

test("a cheating report backed by a suspicious match holds the player at once @s5.3 @s5.4", async () => {
    const rating = 2530;
    const bot = await newPlayer({ prefix: "reportedbot", ratings: { sprint: rating } });
    const victim = await newPlayer({ prefix: "victim", ratings: { sprint: rating } });
    const { matchId } = await sprintWin(bot, victim, true);
    const filed = await report(victim, { subjectId: bot.playerId, matchId, reason: "cheating" });
    expect(filed.status).toBe(200);
    expect(await held(bot.playerId)).toBe(true);
    // A match the reporter didn't play can't back a report.
    const stranger = await newPlayer({ prefix: "stranger" });
    const refused = await report(stranger, {
        subjectId: bot.playerId,
        matchId,
        reason: "cheating",
    });
    expect(await errorCode(refused)).toBe("bad_request");
});
