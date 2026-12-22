import { runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";

import {
    AdminConfig,
    HoldQueue,
    MatchFile,
    PlayerFile,
    PlayerHits,
    QueueHealth,
    ReportQueue,
    Schedule,
    type StaffRole,
} from "@rally/contract/admin";
import { ServerConfig } from "@rally/contract/config";
import { PROTOCOL_VERSION } from "@rally/contract/protocol";
import { ProView } from "@rally/contract/purchases";
import { queueKey } from "@rally/contract/queue";
import { FairPlay } from "@rally/contract/reports";
import { matchId, matchWrite, type SeatFact } from "@rally/db/matches";
import { playerById } from "@rally/db/players";
import { ratingsFor } from "@rally/db/ratings";
import { standings } from "@rally/db/safety";
import { addDays, utcDate } from "@rally/rules/calendar";
import { dailyPuzzle } from "@rally/rules/daily";

import { accessEmail } from "./access.ts";
import {
    Client,
    FAKES,
    call,
    env,
    freshEmail,
    makePlayer,
    makePlayerWith,
    post,
    pushesTo,
    resetClock,
    withPushToken,
    type TestPlayer,
} from "./client.workerd.ts";
import { database } from "./database.ts";

afterEach(resetClock);

async function accessToken(email: string): Promise<string> {
    const reply = await fetch(`${FAKES}/access/token`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
    });
    return ((await reply.json()) as { token: string }).token;
}

type Staffer = { email: string; token: string };

async function staffer(role: StaffRole): Promise<Staffer> {
    const email = freshEmail(role);
    expect((await post("/v1/dev/staff", { email, role })).status).toBe(201);
    return { email, token: await accessToken(email) };
}

function as(staff: Staffer, method: string, path: string, body?: unknown): Promise<Response> {
    return call(method, path, {
        ...(body === undefined ? {} : { body }),
        headers: { "Cf-Access-Jwt-Assertion": staff.token },
    });
}

async function json<T>(response: Response, schema: { parse(v: unknown): T }): Promise<T> {
    if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
    return schema.parse(await response.json());
}

async function code(response: Response): Promise<string> {
    return ((await response.json()) as { error: { code: string } }).error.code;
}

/** A rated Sprint match written as the Duel would, with suspicion and ratings on each seat. */
async function playMatch(
    winner: TestPlayer,
    loser: TestPlayer,
    options: { suspicion?: number; ratings?: [number, number, number, number] } = {},
): Promise<string> {
    const id = matchId(Date.now() - 120_000);
    const [wb, wa, lb, la] = options.ratings ?? [1500, 1510, 1500, 1490];
    const seat = (
        n: number,
        player: TestPlayer,
        result: 0 | 1,
        before: number,
        after: number,
        suspicion: number | null,
    ): SeatFact => ({
        seat: n,
        playerId: player.playerId,
        ghost: null,
        result,
        rating: before,
        deviation: 60,
        ratingAfter: after,
        deviationAfter: 58,
        volatilityAfter: 0.06,
        suspicion,
        answers: [{ idx: 0, template: 1, ms: 900, wrong: 0, value: null }],
    });
    await database(env).transaction(
        matchWrite({
            id,
            mode: "sprint",
            kind: "queue",
            rated: true,
            seed: 42,
            generator: 1,
            settings: { band: 1 },
            room: null,
            colo: "LHR",
            startedAt: new Date(Date.now() - 100_000).toISOString(),
            endedAt: new Date(Date.now() - 10_000).toISOString(),
            ending: "finished",
            seats: [
                seat(0, winner, 1, wb, wa, options.suspicion ?? null),
                seat(1, loser, 0, lb, la, null),
            ],
            ratings: [
                { playerId: winner.playerId, rating: wa, deviation: 58, volatility: 0.06 },
                { playerId: loser.playerId, rating: la, deviation: 58, volatility: 0.06 },
            ],
            days: [],
        }),
    );
    return id;
}

describe("access", () => {
    it("needs an Access token from the trusted issuer and a row in staff", async () => {
        expect(await code(await call("GET", "/v1/admin/me"))).toBe("unauthorized");
        const stranger = { email: "x", token: await accessToken(freshEmail("nobody")) };
        expect(await code(await as(stranger, "GET", "/v1/admin/me"))).toBe("forbidden");
        const support = await staffer("support");
        expect(await (await as(support, "GET", "/v1/admin/me")).json()).toEqual({
            email: support.email,
            role: "support",
        });
        expect(await code(await as(support, "GET", "/v1/admin/holds"))).toBe("forbidden");
        const forged = { ...support, token: `${support.token.slice(0, -4)}AAAA` };
        expect(await code(await as(forged, "GET", "/v1/admin/me"))).toBe("unauthorized");
    });

    it("trusts only the configured issuer once the stand-ins are off", async () => {
        const token = await accessToken("admin@rally.localhost");
        const request = new Request("http://admin.rally.localhost/v1/admin/me", {
            headers: { "Cf-Access-Jwt-Assertion": token },
        });
        expect(await accessEmail(env, request)).toBe("admin@rally.localhost");
        const elsewhere = {
            ...env,
            RALLY_STAND_INS: "0",
            ACCESS_TEAM_DOMAIN: `${FAKES}/another-team`,
            ACCESS_AUD: "rally-local-access",
        };
        expect(await accessEmail(elsewhere, request)).toBeNull();
    });
});

describe("reports and the report queue", () => {
    it("files, caps at ten a day, closes with a reason and tells the reporter", async () => {
        const [reporter, subject] = [await makePlayer(), await makePlayer()];
        const token = await withPushToken(reporter);
        const filed = await post(
            "/v1/reports",
            { subjectId: subject.playerId, reason: "username" },
            reporter.jwt,
        );
        const { id } = (await filed.json()) as { id: string };
        const again = await post(
            "/v1/reports",
            { subjectId: subject.playerId, reason: "username" },
            reporter.jwt,
        );
        expect(((await again.json()) as { id: string }).id).toBe(id);
        for (let i = 0; i < 9; i++) {
            const other = await makePlayer();
            const reply = await post(
                "/v1/reports",
                { subjectId: other.playerId, reason: "harassment" },
                reporter.jwt,
            );
            expect(reply.status).toBe(200);
        }
        const over = await post(
            "/v1/reports",
            { subjectId: subject.playerId, reason: "harassment" },
            reporter.jwt,
        );
        expect(await code(over)).toBe("report_limit");

        const moderator = await staffer("moderator");
        const queue = await json(await as(moderator, "GET", "/v1/admin/reports"), ReportQueue);
        expect(queue.items.find((r) => r.id === id)).toMatchObject({ status: "open" });
        await as(moderator, "POST", `/v1/admin/reports/${id}/assign`, { mine: true });
        const mine = await json(
            await as(moderator, "GET", "/v1/admin/reports?status=mine"),
            ReportQueue,
        );
        expect(mine.items.map((r) => r.id)).toEqual([id]);
        const missing = await as(moderator, "POST", `/v1/admin/reports/${id}/close`, {
            outcome: "upheld",
        });
        expect(await code(missing)).toBe("bad_request");
        const closed = await as(moderator, "POST", `/v1/admin/reports/${id}/close`, {
            outcome: "upheld",
            reason: "Name is a slur in Spanish",
        });
        expect(((await closed.json()) as { status: string }).status).toBe("closed");
        const push = (await pushesTo(token))[0];
        expect(push?.title).toBe("Your report was reviewed");
        expect(push?.data?.url).toBe("rally:///fair-play");
        const mine2 = await json(
            await call("GET", "/v1/fair-play", { jwt: reporter.jwt }),
            FairPlay,
        );
        expect(mine2.reports.find((r) => r.id === id)?.closed).toBe(true);
    });

    it("opens a fair-play case when a second person reports cheating", async () => {
        const subject = await makePlayer();
        const [a, b] = [await makePlayer(), await makePlayer()];
        await post("/v1/reports", { subjectId: subject.playerId, reason: "cheating" }, a.jwt);
        const db = database(env);
        expect((await standings(db, [subject.playerId])).get(subject.playerId)?.held).toBe(false);
        await post("/v1/reports", { subjectId: subject.playerId, reason: "cheating" }, b.jwt);
        expect((await standings(db, [subject.playerId])).get(subject.playerId)?.held).toBe(true);
    });
});

describe("fair play", () => {
    it("holds a cheating player in one nightly run and pairs them only with held players", async () => {
        const cheater = await makePlayerWith({ ratings: { reach: 2950 } });
        const honest = await makePlayerWith({ ratings: { reach: 2950 } });
        for (let i = 0; i < 3; i++)
            await playMatch(cheater, await makePlayer(), { suspicion: 0.9 });
        const db = database(env);
        expect((await standings(db, [cheater.playerId])).get(cheater.playerId)?.held).toBe(false);
        expect((await post("/v1/dev/jobs/nightly", {})).status).toBe(200);
        expect((await standings(db, [cheater.playerId])).get(cheater.playerId)?.held).toBe(true);

        const sockets = [
            await Client.open("/v1/live", cheater.jwt),
            await Client.open("/v1/live", honest.jwt),
        ];
        for (const socket of sockets) {
            socket.send({ type: "search", mode: "reach", rated: false });
            await socket.next("searching");
        }
        const queue = env.QUEUE.getByName(queueKey("reach", false));
        await runDurableObjectAlarm(queue);
        const tickets = await queue.tickets();
        expect(tickets.find((t) => t.playerId === cheater.playerId)?.held).toBe(true);
        expect(tickets.find((t) => t.playerId === honest.playerId)?.held).toBe(false);
        for (const socket of sockets) {
            socket.send({ type: "cancel" });
            socket.close();
        }

        const reviewer = await staffer("reviewer");
        const holds = await json(await as(reviewer, "GET", "/v1/admin/holds"), HoldQueue);
        const hold = holds.items.find((h) => h.player.id === cheater.playerId);
        expect(hold?.suspicion).toBeCloseTo(2.7, 5);
        const taken = await as(reviewer, "POST", `/v1/admin/holds/${hold?.id}/assign`, {
            mine: true,
        });
        expect(((await taken.json()) as { staff: string }).staff).toBe(reviewer.email);

        const warned = await as(reviewer, "POST", "/v1/admin/actions", {
            type: "warn",
            playerId: cheater.playerId,
            reason: "Answer times below the human floor in three matches",
        });
        expect(warned.status).toBe(200);
        expect((await standings(db, [cheater.playerId])).get(cheater.playerId)?.held).toBe(false);
        const notices = await json(
            await call("GET", "/v1/fair-play", { jwt: cheater.jwt }),
            FairPlay,
        );
        const warning = notices.notices[0];
        expect(warning).toMatchObject({ kind: "warning", appeal: null });
        expect(warning?.appealUntil).not.toBeNull();

        const appeal = await post(
            "/v1/fair-play/appeals",
            { notice: warning?.id, note: "I practise times tables every evening." },
            cheater.jwt,
        );
        const { id: appealId } = (await appeal.json()) as { id: string };
        const same = await as(reviewer, "POST", `/v1/admin/reports/${appealId}/close`, {
            outcome: "dismissed",
            reason: "Reviewed again",
        });
        expect(await code(same)).toBe("forbidden");
        const second = await staffer("reviewer");
        const closed = await as(second, "POST", `/v1/admin/reports/${appealId}/close`, {
            outcome: "dismissed",
            reason: "Times stay below the floor on replay",
        });
        expect(closed.status).toBe(200);
        const after = await json(
            await call("GET", "/v1/fair-play", { jwt: cheater.jwt }),
            FairPlay,
        );
        expect(after.notices[0]?.appeal).toBe("dismissed");
    });

    it("refunds opponents' lost points once, resets a mode and voids a match with audits", async () => {
        const cheater = await makePlayer();
        const victim = await makePlayer();
        const since = new Date(Date.now() - 3_600_000).toISOString();
        const match = await playMatch(cheater, victim, { ratings: [1500, 1514, 1500, 1486] });
        const reviewer = await staffer("reviewer");
        const act = (body: object) => as(reviewer, "POST", "/v1/admin/actions", body);
        const reason = "Confirmed solver use";
        expect(
            (await act({ type: "refund", playerId: cheater.playerId, since, reason })).status,
        ).toBe(200);
        expect(
            (await act({ type: "refund", playerId: cheater.playerId, since, reason })).status,
        ).toBe(200);
        const db = database(env);
        expect((await ratingsFor(db, [victim.playerId], "sprint"))[0]?.rating).toBeCloseTo(1500, 3);
        const told = await json(await call("GET", "/v1/fair-play", { jwt: victim.jwt }), FairPlay);
        expect(told.notices[0]).toMatchObject({ kind: "refund", points: 14, appealUntil: null });

        expect(
            (await act({ type: "reset", playerId: cheater.playerId, mode: "sprint", reason }))
                .status,
        ).toBe(200);
        expect((await ratingsFor(db, [cheater.playerId], "sprint"))[0]?.rating).toBe(1200);
        expect((await act({ type: "void", matchId: match, reason })).status).toBe(200);
        const file = await json(await as(reviewer, "GET", `/v1/admin/matches/${match}`), MatchFile);
        expect(file.ending).toBe("void");
        expect(file.audits.map((a) => a.action)).toEqual(["match.void"]);
        expect(file.band).toBe(1);
        expect(file.log).toBeNull();
        const support = await staffer("support");
        const refused = await as(support, "POST", "/v1/admin/actions", {
            type: "void",
            matchId: match,
            reason,
        });
        expect(await code(refused)).toBe("forbidden");
    });

    it("renames to a generated name, and restricts and bans until lifted", async () => {
        const player = await makePlayer();
        const friend = await makePlayer();
        const moderator = await staffer("moderator");
        const act = (body: object) => as(moderator, "POST", "/v1/admin/actions", body);
        const reason = "Upheld username report";
        expect((await act({ type: "rename", playerId: player.playerId, reason })).status).toBe(200);
        const renamed = await playerById(database(env), player.playerId);
        expect(renamed?.username).toMatch(/^player_\d{5}$/);

        await act({ type: "restrict", playerId: player.playerId, days: 7, reason });
        const ask = () => post("/v1/friends", { playerId: friend.playerId }, player.jwt);
        expect(await code(await ask())).toBe("forbidden");
        await act({ type: "unrestrict", playerId: player.playerId, reason: "Lifted early" });
        expect((await ask()).status).toBe(204);

        await act({ type: "ban", playerId: player.playerId, days: null, reason: "Repeated abuse" });
        const file = await json(
            await as(moderator, "GET", `/v1/admin/players/${player.playerId}`),
            PlayerFile,
        );
        expect(file.standing.banned).toBe(true);
        expect(file.player.email).toBeNull();
        expect(file.audits.map((a) => a.action)).toEqual(
            expect.arrayContaining([
                "player.rename",
                "player.restrict",
                "player.unrestrict",
                "player.ban",
            ]),
        );
        const notices = await json(
            await call("GET", "/v1/fair-play", { jwt: player.jwt }),
            FairPlay,
        );
        expect(notices.notices.map((n) => n.kind)).toEqual(["banned", "restricted", "rename"]);
        expect(notices.notices[0]?.active).toBe(true);
        await act({ type: "unban", playerId: player.playerId, reason: "Appeal upheld" });
        expect(
            (await standings(database(env), [player.playerId])).get(player.playerId)?.banned,
        ).toBe(false);
    });
});

describe("players, Pro and operations", () => {
    it("finds players, showing emails only to roles that need them, and grants Pro", async () => {
        const email = freshEmail("lookup");
        await call("POST", "/v1/auth/email/start", { body: { email } });
        const session = (await (
            await call("POST", "/v1/auth/email/verify", { body: { email, code: "000000" } })
        ).json()) as { jwt: string; session: string; playerId: string };
        const username = `look_${crypto.randomUUID().slice(0, 6)}`;
        const signed = await call("POST", "/v1/auth/sign-up", {
            jwt: session.jwt,
            body: { session: session.session, born: "1994-03", username, timezone: "UTC" },
        });
        expect(signed.status).toBe(200);
        const support = await staffer("support");
        const reviewer = await staffer("reviewer");
        const bySupport = await json(
            await as(support, "GET", `/v1/admin/players?q=${encodeURIComponent(email)}`),
            PlayerHits,
        );
        expect(bySupport.items).toEqual([expect.objectContaining({ username, email })]);
        const byReviewer = await json(
            await as(reviewer, "GET", `/v1/admin/players?q=${username}`),
            PlayerHits,
        );
        expect(byReviewer.items[0]).toMatchObject({ username, email: null });
        const hidden = await json(
            await as(reviewer, "GET", `/v1/admin/players?q=${encodeURIComponent(email)}`),
            PlayerHits,
        );
        expect(hidden.items).toEqual([]);

        const granted = await as(support, "POST", "/v1/admin/actions", {
            type: "grant",
            playerId: session.playerId,
            days: 30,
            reason: "Goodwill after a lost streak",
        });
        expect(granted.status).toBe(200);
        const pro = await json(await call("GET", "/v1/pro", { jwt: session.jwt }), ProView);
        expect(pro).toMatchObject({ pro: true, status: "active", product: "rally_pro_grant" });
    });

    it("schedules and swaps the daily, reports queue health and sets config", async ({
        onTestFinished,
    }) => {
        const admin = await staffer("admin");
        const schedule = await json(await as(admin, "GET", "/v1/admin/puzzles"), Schedule);
        expect(schedule.days).toHaveLength(60);
        const day = addDays(utcDate(Date.now()), 40);
        onTestFinished(async () => {
            await database(env).query({
                text: "delete from puzzles where day = $1::date",
                values: [day],
            });
        });
        const other = dailyPuzzle(1, addDays(day, 400));
        const swap = {
            tiles: other.tiles,
            target: other.target,
            generator: 1,
            reason: "Too close to yesterday's",
        };
        expect((await as(admin, "PUT", `/v1/admin/puzzles/${day}`, swap)).status).toBe(200);
        const after = await json(
            await as(admin, "GET", `/v1/admin/puzzles?from=${day}&days=1`),
            Schedule,
        );
        expect(after.days[0]).toMatchObject({ day, target: other.target, scheduled: true });
        const bad = await as(admin, "PUT", `/v1/admin/puzzles/${day}`, { ...swap, target: 1 });
        expect(await code(bad)).toBe("bad_request");

        const health = await json(await as(admin, "GET", "/v1/admin/queues"), QueueHealth);
        expect(health.share.map((s) => s.mode)).toEqual(["sprint", "reach", "recall"]);

        const set = (body: object) => as(admin, "PUT", "/v1/admin/config", body);
        const flag = `flag_${crypto.randomUUID().slice(0, 6)}`;
        const config = await json(
            await set({ key: "flag", name: flag, on: true, reason: "Trying it with staff" }),
            AdminConfig,
        );
        expect(config.flags.find((f) => f.name === flag)).toMatchObject({ on: true });
        const tooNew = await set({
            key: "min_protocol",
            version: PROTOCOL_VERSION + 1,
            reason: "Too soon",
        });
        expect(await code(tooNew)).toBe("bad_request");
        const served = await json(await call("GET", "/v1/config"), ServerConfig);
        expect(served.flags[flag]).toBe(true);
        const moderator = await staffer("moderator");
        expect(
            await code(
                await as(moderator, "PUT", "/v1/admin/config", {
                    key: "flag",
                    name: flag,
                    on: false,
                    reason: "No",
                }),
            ),
        ).toBe("forbidden");
    });
});
