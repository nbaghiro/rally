// The admin console's API under /v1/admin (product.md 6.2). Every route checks the Cloudflare
// Access token and the caller's row in `staff`, then the roles ADMIN_ROUTES allows. Every write
// carries a reason and is written to `audits` in the same batch as the change. Emails are shown
// only to the roles that need them.
import { Hono, type Context } from "hono";

import {
    ADMIN_ROUTES,
    EMAIL_ROLES,
    mayAct,
    mayCall,
    type ActionReply,
    type AdminAction,
    type AdminConfig,
    type AdminReport,
    type AdminRouteKey,
    type Assign,
    type ConfigChange,
    type HoldCase as HoldCaseView,
    type PlayerFile,
    type PlayerHit,
    type PuzzleSwap,
    type QueueHealth,
    type ReportClose,
    type Schedule,
    type ScheduledDay,
} from "@rally/contract/admin";
import { FlagName } from "@rally/contract/config";
import { IntegrityVerdict } from "@rally/contract/devices";
import { PlayerId, type Mode } from "@rally/contract/primitives";
import { PROTOCOL_VERSION } from "@rally/contract/protocol";
import { queueKey } from "@rally/contract/queue";
import type { z } from "zod";
import { neonEmails, neonUserByEmail } from "@rally/db/accounts";
import {
    firstDay,
    playsPerDay,
    puzzleFor,
    schedule,
    schedulePuzzles,
    swapPuzzle,
} from "@rally/db/daily";
import type { Driver, Statement } from "@rally/db/driver";
import { history, voidMatch } from "@rally/db/matches";
import { grantPro, proFor, purchasesFor } from "@rally/db/money";
import { colos, findPlayers, ratedShare } from "@rally/db/ops";
import { devicesFor, freeUsernames, playerById, rename, type Player } from "@rally/db/players";
import { ratingCards, ratingsFor, setRating } from "@rally/db/ratings";
import {
    addSanction,
    appealText,
    assign,
    audit,
    auditsFor,
    cheatingReportersOf,
    closeCheatingReports,
    closeReport,
    decidedBy,
    endSanction,
    endSanctions,
    holdCases,
    liveConfig,
    refundableSeats,
    reportById,
    reportQueue,
    reportsAround,
    sanctionById,
    sanctionsFor,
    standings,
    type HoldCase,
    type Report,
    type Sanction,
} from "@rally/db/safety";
import { ageOn } from "@rally/rules/age";
import { utcDate } from "@rally/rules/calendar";
import { DAILY_VERSION, dailyPuzzle, isDailyPuzzle } from "@rally/rules/daily";
import { START, displayedDeviation } from "@rally/rules/glicko";
import { isProvisional } from "@rally/rules/ratings";
import { HOLD_NOISE } from "@rally/rules/suspicion";

import { staffFor, type Staff } from "./access.ts";
import { ApiError, type App } from "./api.ts";
import { iso, now } from "./clock.ts";
import { readConfig } from "./config.ts";
import { database } from "./database.ts";
import { appealOutcomeEmail, fairPlayEmail, sendEmail, type FairPlayDecision } from "./email.ts";
import type { Env } from "./env.ts";
import { standInEmail, standInUserId } from "./fakes.ts";
import { HOLD_WINDOW_DAYS } from "./jobs.ts";
import { inspectMatch } from "./inspector.ts";
import { reportPush, sendPush } from "./push.ts";
import { emailOf } from "./safety.ts";

const DAY = 86_400_000;
const MODES: readonly Mode[] = ["sprint", "reach", "recall"];

type Call = { staff: Staff; db: Driver; at: number };

/** The caller, allowed for this route, with the database and the time. */
async function begin(c: Context<App>, key: AdminRouteKey): Promise<Call> {
    const db = database(c.env);
    const staff = await staffFor(c.env, db, c.req.raw);
    if (!mayCall(staff.role, key)) throw new ApiError("forbidden", "Your role can't do this.");
    return { staff, db, at: now() };
}

function check<T>(schema: z.ZodType | undefined, value: unknown, field?: string): T {
    if (!schema) return value as T;
    const result = schema.safeParse(value);
    if (!result.success) {
        const path = result.error.issues[0]?.path.map(String).join(".") || field;
        throw new ApiError("bad_request", result.error.message, path ? { field: path } : {});
    }
    return result.data as T;
}

async function body<T>(c: Context<App>, key: AdminRouteKey): Promise<T> {
    const route = ADMIN_ROUTES[key] as { body?: z.ZodType };
    return check<T>(route.body, await c.req.json().catch(() => ({})));
}

function query<T>(c: Context<App>, key: AdminRouteKey): T {
    const route = ADMIN_ROUTES[key] as { query?: z.ZodType };
    return check<T>(route.query, c.req.query());
}

function seesEmails(staff: Staff): boolean {
    return EMAIL_ROLES.includes(staff.role);
}

async function emailsFor(
    env: Env,
    db: Driver,
    ids: readonly string[],
): Promise<Map<string, string>> {
    if (!readConfig(env).standIns) return neonEmails(db, ids);
    const found = new Map<string, string>();
    for (const id of ids) {
        const email = standInEmail(id);
        if (email) found.set(id, email);
    }
    return found;
}

function hit(
    player: Pick<Player, "id" | "username" | "signedUpAt" | "deletedAt" | "createdAt">,
    email: string | null,
): PlayerHit {
    return {
        id: player.id,
        username: player.username,
        email,
        guest: player.signedUpAt === null,
        deleted: player.deletedAt !== null,
        createdAt: player.createdAt,
    };
}

function reportView(report: Report): AdminReport {
    return {
        id: report.id,
        reporter: { id: report.reporterId, username: report.reporter },
        subject: { id: report.subjectId, username: report.subject },
        matchId: report.matchId,
        reason: report.reason,
        note: report.note && report.appeal ? appealText(report.note) : report.note,
        at: report.at,
        status: report.closedAt ? "closed" : report.assigned ? "assigned" : "open",
        staff: report.closedAt ? report.staff : report.assigned,
        outcome: report.outcome,
        closedAt: report.closedAt,
        appeal: report.appeal,
    };
}

function sanctionView(s: Sanction, at: number) {
    const starts = Date.parse(s.startsAt);
    const ends = s.endsAt === null ? null : Date.parse(s.endsAt);
    return {
        id: s.id,
        type: s.type,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
        reason: s.reason,
        staff: s.staff,
        active: starts <= at && (ends === null || ends > at),
    };
}

function caseView(hold: HoldCase): HoldCaseView {
    return {
        id: hold.id,
        player: { id: hold.playerId, username: hold.username },
        startsAt: hold.startsAt,
        dueAt: iso(Date.parse(hold.startsAt) + 72 * 3_600_000),
        reason: hold.reason,
        staff: hold.assigned,
        suspicion: hold.suspicion,
        matches: hold.matches,
    };
}

function holdWindow(at: number): string {
    return iso(at - HOLD_WINDOW_DAYS * DAY);
}

function auditView(entry: {
    staff: string;
    action: string;
    target: string;
    reason: string;
    data: unknown;
    at: string;
}) {
    return {
        staff: entry.staff,
        action: entry.action,
        target: entry.target,
        reason: entry.reason,
        data: entry.data,
        at: entry.at,
    };
}

/** Tells each reporter their report was looked at, without the outcome (product.md 5.3). */
async function tellReporters(env: Env, db: Driver, reporters: readonly string[], at: number) {
    for (const reporter of new Set(reporters)) {
        await sendPush(env, db, reportPush(reporter), at).catch(() => "failed");
    }
}

/** A fair-play email to the player, when we know their address. */
async function tellPlayer(
    c: Context<App>,
    db: Driver,
    playerId: string,
    decision: FairPlayDecision,
    caseId: string,
    detail?: string,
) {
    const to = await emailOf(c.env, db, playerId);
    if (!to) return;
    const email = fairPlayEmail({
        to,
        decision,
        siteUrl: readConfig(c.env).siteUrl,
        caseId,
        ...(detail ? { detail } : {}),
    });
    c.executionCtx.waitUntil(sendEmail(c.env, email).catch(() => undefined));
}

/** A forced rename's name: player_ and five digits, free and not held. */
async function generatedName(db: Driver, playerId: string, at: string): Promise<string> {
    for (let tries = 0; tries < 5; tries++) {
        const numbers = crypto.getRandomValues(new Uint32Array(10));
        const names = [...numbers].map((n) => `player_${10_000 + (n % 90_000)}`);
        const [free] = await freeUsernames(db, names, playerId, at);
        if (free) return free;
    }
    throw new ApiError("server_error", "No generated name was free.");
}

export const admin = new Hono<App>();

admin.get("/v1/admin/me", async (c) => {
    const { staff } = await begin(c, "GET /v1/admin/me");
    return c.json({ email: staff.email, role: staff.role });
});

admin.get("/v1/admin/players", async (c) => {
    const { staff, db } = await begin(c, "GET /v1/admin/players");
    const { q } = query<{ q: string }>(c, "GET /v1/admin/players");
    const ids: string[] = [];
    let username = q.replace(/^@/, "");
    if (PlayerId.safeParse(q).success) {
        ids.push(q.toLowerCase());
        username = "";
    } else if (q.includes("@") && !q.startsWith("@")) {
        username = "";
        if (seesEmails(staff)) {
            const id = readConfig(c.env).standIns
                ? await standInUserId(q)
                : await neonUserByEmail(db, q);
            if (id) ids.push(id);
        }
    }
    const found = await findPlayers(db, username, ids);
    const emails = seesEmails(staff)
        ? await emailsFor(
              c.env,
              db,
              found.map((p) => p.id),
          )
        : new Map<string, string>();
    return c.json({
        items: found.map((p) => ({
            ...p,
            email: p.guest ? null : (emails.get(p.id) ?? null),
        })),
    });
});

admin.get("/v1/admin/players/:id", async (c) => {
    const { staff, db, at } = await begin(c, "GET /v1/admin/players/:id");
    const id = check<string>(PlayerId, c.req.param("id"), "id");
    const player = await playerById(db, id);
    if (!player) throw new ApiError("not_found");
    const [cards, matches, reports, sanctions, pro, purchases, devices, audits, standing, emails] =
        await Promise.all([
            Promise.all(MODES.map((mode) => ratingCards(db, [id], mode))),
            history(db, id, { limit: 50 }),
            reportsAround(db, id),
            sanctionsFor(db, id),
            proFor(db, id),
            purchasesFor(db, id),
            devicesFor(db, id),
            auditsFor(db, id),
            standings(db, [id]),
            seesEmails(staff)
                ? emailsFor(c.env, db, [id])
                : Promise.resolve(new Map<string, string>()),
        ]);
    const today = utcDate(at);
    const age = player.born ? ageOn(player.born, today) : null;
    const file: PlayerFile = {
        player: {
            ...hit(player, player.signedUpAt === null ? null : (emails.get(id) ?? null)),
            country: player.country,
            timezone: player.timezone,
            signedUpAt: player.signedUpAt,
            deletedAt: player.deletedAt,
            teen: age !== null && age >= 13 && age < 18,
        },
        standing: standing.get(id) ?? { held: false, banned: false, restricted: false },
        ratings: cards.flatMap((list, i) =>
            list.map((card) => {
                const deviation = displayedDeviation(card, Date.parse(card.playedAt), at);
                return {
                    mode: MODES[i] as Mode,
                    rating: card.rating,
                    deviation,
                    provisional: isProvisional(card.games, deviation),
                    games: card.games,
                    playedAt: card.playedAt,
                };
            }),
        ),
        matches: matches.map((m) => ({
            id: m.matchId,
            mode: m.mode,
            kind: m.kind,
            rated: m.rated,
            ending: m.ending,
            startedAt: m.startedAt,
            endedAt: m.endedAt,
            opponent: m.opponent?.playerId
                ? { id: m.opponent.playerId, username: m.opponent.username }
                : null,
            ghost: m.opponent?.ghost ?? false,
            result: m.result,
            rating: m.rating,
            ratingAfter: m.ratingAfter,
            suspicion: m.suspicion,
        })),
        reports: { about: reports.about.map(reportView), filed: reports.filed.map(reportView) },
        sanctions: sanctions.map((s) => sanctionView(s, at)),
        pro: { pro: pro.pro, status: pro.status, product: pro.product, expiresAt: pro.expiresAt },
        purchases: purchases.map(({ playerId: _p, ...purchase }) => purchase),
        devices: devices.map((d) => ({
            id: d.id,
            platform: d.platform,
            version: d.version,
            integrity: IntegrityVerdict.safeParse(d.integrity).data ?? null,
            push: d.pushToken !== null,
            seenAt: d.seenAt,
        })),
        audits: audits.map(auditView),
    };
    return c.json(file);
});

admin.get("/v1/admin/matches/:id", async (c) => {
    const { db } = await begin(c, "GET /v1/admin/matches/:id");
    const id = check<string>(PlayerId, c.req.param("id"), "id");
    const file = await inspectMatch(c.env, db, id);
    if (!file) throw new ApiError("not_found");
    return c.json(file);
});

// Queues

admin.get("/v1/admin/holds", async (c) => {
    const { db, at } = await begin(c, "GET /v1/admin/holds");
    const cases = await holdCases(db, { since: holdWindow(at), noise: HOLD_NOISE });
    return c.json({ items: cases.map(caseView) });
});

admin.post("/v1/admin/holds/:id/assign", async (c) => {
    const { staff, db, at } = await begin(c, "POST /v1/admin/holds/:id/assign");
    const { mine } = await body<z.infer<typeof Assign>>(c, "POST /v1/admin/holds/:id/assign");
    const id = check<string>(PlayerId, c.req.param("id"), "id");
    const [found] = await holdCases(db, { since: holdWindow(at), noise: HOLD_NOISE, id });
    if (!found) throw new ApiError("not_found", "No running hold with that id.");
    await db.query(
        assign({ staff: staff.email, target: id, to: mine ? staff.email : null, at: iso(at) }),
    );
    const [updated] = await holdCases(db, { since: holdWindow(at), noise: HOLD_NOISE, id });
    return c.json(caseView(updated ?? found));
});

admin.get("/v1/admin/reports", async (c) => {
    const { staff, db } = await begin(c, "GET /v1/admin/reports");
    const { status } = query<{ status: "open" | "mine" | "closed" }>(c, "GET /v1/admin/reports");
    const reports = await reportQueue(db, { status, staff: staff.email });
    return c.json({ items: reports.map(reportView) });
});

admin.post("/v1/admin/reports/:id/assign", async (c) => {
    const { staff, db, at } = await begin(c, "POST /v1/admin/reports/:id/assign");
    const { mine } = await body<z.infer<typeof Assign>>(c, "POST /v1/admin/reports/:id/assign");
    const id = check<string>(PlayerId, c.req.param("id"), "id");
    const report = await reportById(db, id);
    if (!report) throw new ApiError("not_found");
    if (report.closedAt) throw new ApiError("conflict", "This report is closed.");
    await db.query(
        assign({ staff: staff.email, target: id, to: mine ? staff.email : null, at: iso(at) }),
    );
    return c.json(reportView((await reportById(db, id)) ?? report));
});

admin.post("/v1/admin/reports/:id/close", async (c) => {
    const { staff, db, at } = await begin(c, "POST /v1/admin/reports/:id/close");
    const input = await body<z.infer<typeof ReportClose>>(c, "POST /v1/admin/reports/:id/close");
    const id = check<string>(PlayerId, c.req.param("id"), "id");
    const report = await reportById(db, id);
    if (!report) throw new ApiError("not_found");
    if (report.closedAt) throw new ApiError("conflict", "This report is already closed.");
    const statements: Statement[] = [
        closeReport(id, staff.email, input.outcome, iso(at)),
        audit({
            staff: staff.email,
            action: report.appeal ? "appeal.close" : "report.close",
            target: report.subjectId,
            reason: input.reason,
            data: { report: id, outcome: input.outcome },
            at: iso(at),
        }),
    ];
    if (report.appeal) {
        // An appeal is reviewed by someone other than whoever made the decision.
        if ((await decidedBy(db, report.appeal)) === staff.email) {
            throw new ApiError(
                "forbidden",
                "Someone else needs to review an appeal of your own decision.",
            );
        }
        const decision = await sanctionById(db, report.appeal);
        if (input.outcome === "upheld" && decision && decision.playerId === report.subjectId) {
            statements.push(endSanction(decision.id, iso(at)));
        }
    }
    await db.transaction(statements);
    if (report.appeal) {
        const to = await emailOf(c.env, db, report.subjectId);
        if (to) {
            const email = appealOutcomeEmail({
                to,
                upheld: input.outcome === "upheld",
                siteUrl: readConfig(c.env).siteUrl,
                caseId: id,
            });
            c.executionCtx.waitUntil(sendEmail(c.env, email).catch(() => undefined));
        }
    } else {
        c.executionCtx.waitUntil(tellReporters(c.env, db, [report.reporterId], at));
    }
    return c.json(reportView((await reportById(db, id)) ?? report));
});

// Actions

/**
 * A decision on a held player ends their fair-play case: the hold ends, the cheating reports
 * about them close as upheld, their reporters hear back, and the player gets the email.
 */
async function decideCase(playerId: string, staff: Staff, db: Driver, at: number, reason: string) {
    const held = (await standings(db, [playerId])).get(playerId)?.held ?? false;
    if (!held) return { held, statements: [] as Statement[], reporters: [] as string[] };
    const reporters = await cheatingReportersOf(db, playerId);
    return {
        held,
        reporters,
        statements: [
            endSanctions(playerId, "hold", iso(at)),
            closeCheatingReports(playerId, staff.email, "upheld", iso(at)),
            audit({
                staff: staff.email,
                action: "hold.end",
                target: playerId,
                reason,
                at: iso(at),
            }),
        ],
    };
}

admin.post("/v1/admin/actions", async (c) => {
    const { staff, db, at } = await begin(c, "POST /v1/admin/actions");
    const action = await body<AdminAction>(c, "POST /v1/admin/actions");
    if (!mayAct(staff.role, action.type)) {
        throw new ApiError("forbidden", "Your role can't take this action.");
    }
    const when = iso(at);
    const note = (name: string, target: string, data?: Record<string, unknown>) =>
        audit({
            staff: staff.email,
            action: name,
            target,
            reason: action.reason,
            at: when,
            ...(data ? { data } : {}),
        });
    const reply = (name: string, target: string): ActionReply => ({
        action: name,
        target,
        at: when,
    });

    if (action.type === "void") {
        const match = await db.query({
            text: "select ending from matches where id = $1",
            values: [action.matchId],
        });
        if (!match.rows[0]) throw new ApiError("not_found", "No such match.");
        await db.transaction([voidMatch(action.matchId), note("match.void", action.matchId)]);
        return c.json(reply("match.void", action.matchId));
    }

    const player = await playerById(db, action.playerId);
    if (!player) throw new ApiError("not_found", "No such player.");
    const id = player.id;
    const sanctionId = crypto.randomUUID();
    const sanction = (type: Sanction["type"], endsAt: string | null) =>
        addSanction({
            id: sanctionId,
            playerId: id,
            type,
            startsAt: when,
            endsAt,
            reason: action.reason,
            staff: staff.email,
        });

    switch (action.type) {
        case "warn": {
            const decided = await decideCase(id, staff, db, at, action.reason);
            await db.transaction([
                sanction("warn", when),
                note("player.warn", id),
                ...decided.statements,
            ]);
            if (decided.held) await tellPlayer(c, db, id, "warning", sanctionId);
            c.executionCtx.waitUntil(tellReporters(c.env, db, decided.reporters, at));
            return c.json(reply("player.warn", id));
        }
        case "rename": {
            if (!player.username) throw new ApiError("conflict", "This player has no username.");
            const name = await generatedName(db, id, when);
            const reporters = (await reportsAround(db, id)).about.filter(
                (r) => r.reason === "username" && r.closedAt === null,
            );
            await db.transaction([
                ...rename(id, name, when),
                sanction("rename", when),
                ...reporters.map((r) => closeReport(r.id, staff.email, "upheld", when)),
                note("player.rename", id, { from: player.username, to: name }),
            ]);
            c.executionCtx.waitUntil(
                tellReporters(
                    c.env,
                    db,
                    reporters.map((r) => r.reporterId),
                    at,
                ),
            );
            return c.json(reply("player.rename", id));
        }
        case "hold": {
            const held = (await standings(db, [id])).get(id)?.held;
            if (held) throw new ApiError("conflict", "This player is already on hold.");
            await db.transaction([sanction("hold", null), note("player.hold", id)]);
            return c.json(reply("player.hold", id));
        }
        case "clear": {
            const held = (await standings(db, [id])).get(id)?.held;
            if (!held) throw new ApiError("conflict", "This player isn't on hold.");
            const reporters = await cheatingReportersOf(db, id);
            await db.transaction([
                endSanctions(id, "hold", when),
                closeCheatingReports(id, staff.email, "dismissed", when),
                note("hold.clear", id),
            ]);
            c.executionCtx.waitUntil(tellReporters(c.env, db, reporters, at));
            return c.json(reply("hold.clear", id));
        }
        case "ban":
        case "restrict": {
            const ends = action.days === null ? null : iso(at + action.days * DAY);
            const decided =
                action.type === "ban"
                    ? await decideCase(id, staff, db, at, action.reason)
                    : { held: false, statements: [], reporters: [] };
            await db.transaction([
                sanction(action.type, ends),
                note(`player.${action.type}`, id, { days: action.days }),
                ...decided.statements,
            ]);
            if (decided.held) {
                await tellPlayer(
                    c,
                    db,
                    id,
                    ends ? "suspended" : "banned",
                    sanctionId,
                    ends ? new Date(ends).toUTCString().slice(5, 16) : undefined,
                );
            }
            c.executionCtx.waitUntil(tellReporters(c.env, db, decided.reporters, at));
            return c.json(reply(`player.${action.type}`, id));
        }
        case "unban":
        case "unrestrict": {
            const type = action.type === "unban" ? "ban" : "restrict";
            const standing = (await standings(db, [id])).get(id);
            if (!(type === "ban" ? standing?.banned : standing?.restricted)) {
                throw new ApiError("conflict", `This player has no running ${type}.`);
            }
            await db.transaction([endSanctions(id, type, when), note(`player.${action.type}`, id)]);
            return c.json(reply(`player.${action.type}`, id));
        }
        case "reset": {
            const decided = await decideCase(id, staff, db, at, action.reason);
            const auditId = crypto.randomUUID();
            const reset = setRating({
                id: auditId,
                staff: staff.email,
                action: "rating.reset",
                playerId: id,
                mode: action.mode,
                rating: START.rating,
                deviation: START.deviation,
                volatility: START.volatility,
                reason: action.reason,
                at: when,
                data: { notice: true },
            });
            await db.transaction([...reset, ...decided.statements]);
            const names: Record<Mode, string> = {
                sprint: "Sprint",
                reach: "Reach",
                recall: "Recall",
            };
            await tellPlayer(c, db, id, "reset", auditId, names[action.mode]);
            c.executionCtx.waitUntil(tellReporters(c.env, db, decided.reporters, at));
            return c.json(reply("rating.reset", id));
        }
        case "refund": {
            const seats = await refundableSeats(db, id, action.since);
            const groups = new Map<
                string,
                { playerId: string; mode: Mode; points: number; matches: string[] }
            >();
            for (const seat of seats) {
                const key = `${seat.playerId}:${seat.mode}`;
                const group = groups.get(key) ?? {
                    playerId: seat.playerId,
                    mode: seat.mode as Mode,
                    points: 0,
                    matches: [],
                };
                group.points += seat.lost;
                group.matches.push(seat.matchId);
                groups.set(key, group);
            }
            const statements: Statement[] = [];
            for (const group of groups.values()) {
                const [current] = await ratingsFor(db, [group.playerId], group.mode);
                if (!current) continue;
                statements.push(
                    ...setRating({
                        staff: staff.email,
                        action: "rating.refund",
                        playerId: group.playerId,
                        mode: group.mode,
                        rating: current.rating + group.points,
                        deviation: current.deviation,
                        volatility: current.volatility,
                        reason: action.reason,
                        at: when,
                        data: {
                            notice: true,
                            cheater: id,
                            points: group.points,
                            matches: group.matches,
                        },
                    }),
                );
            }
            statements.push(
                note("player.refund", id, {
                    since: action.since,
                    opponents: groups.size,
                    matches: seats.length,
                }),
            );
            await db.transaction(statements);
            return c.json(reply("player.refund", id));
        }
        case "grant": {
            const expires = iso(at + action.days * DAY);
            await db.transaction([
                grantPro({ id: sanctionId, playerId: id, at: when, expiresAt: expires }),
                note("pro.grant", id, { days: action.days, expiresAt: expires }),
            ]);
            return c.json(reply("pro.grant", id));
        }
    }
});

// The daily schedule

function slot(
    puzzle: { day: string; tiles: number[]; target: number; generator: number },
    scheduled: boolean,
    plays: number,
): ScheduledDay {
    return { ...puzzle, scheduled, plays };
}

admin.get("/v1/admin/puzzles", async (c) => {
    const { db, at } = await begin(c, "GET /v1/admin/puzzles");
    const input = query<{ from?: string; days: number }>(c, "GET /v1/admin/puzzles");
    const today = utcDate(at);
    const from = input.from ?? today;
    const [rows, plays, launch] = await Promise.all([
        schedule(db, from, input.days),
        playsPerDay(db, from, input.days),
        firstDay(db),
    ]);
    const byDay = new Map(rows.map((p) => [p.day, p]));
    const days: ScheduledDay[] = [];
    for (let i = 0; i < input.days; i++) {
        const day = new Date(Date.parse(`${from}T00:00:00Z`) + i * DAY).toISOString().slice(0, 10);
        const found = byDay.get(day);
        if (found) {
            days.push(slot(found, true, plays.get(day) ?? 0));
        } else {
            const drawn = dailyPuzzle(DAILY_VERSION, day);
            days.push(
                slot(
                    { day, tiles: drawn.tiles, target: drawn.target, generator: DAILY_VERSION },
                    false,
                    0,
                ),
            );
        }
    }
    return c.json<Schedule>({ launchDay: launch ?? today, today, days });
});

admin.put("/v1/admin/puzzles/:day", async (c) => {
    const { staff, db, at } = await begin(c, "PUT /v1/admin/puzzles/:day");
    const input = await body<PuzzleSwap>(c, "PUT /v1/admin/puzzles/:day");
    const day = c.req.param("day");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day))
        throw new ApiError("bad_request", "Bad date.", { field: "day" });
    if (day < utcDate(at)) throw new ApiError("conflict", "That day has passed.");
    if (input.generator !== DAILY_VERSION) {
        throw new ApiError("bad_request", "Unknown daily generator.", { field: "generator" });
    }
    if (!isDailyPuzzle(input.tiles, input.target)) {
        throw new ApiError(
            "bad_request",
            "A daily needs a target from 100 to 999 with one shortest solution in 3 or 4 steps.",
            { field: "target" },
        );
    }
    const before = await puzzleFor(db, day);
    const puzzle = { day, tiles: input.tiles, target: input.target, generator: input.generator };
    try {
        await db.transaction([
            schedulePuzzles([before ?? puzzle]),
            ...swapPuzzle(puzzle),
            audit({
                staff: staff.email,
                action: "puzzle.swap",
                target: day,
                reason: input.reason,
                data: { from: before, to: puzzle },
                at: iso(at),
            }),
        ]);
    } catch (error) {
        if (String(error).includes("already played")) {
            throw new ApiError("conflict", "Players have already opened this day's puzzle.");
        }
        throw error;
    }
    return c.json(slot(puzzle, true, 0));
});

// Queue health

function percentile(values: readonly number[], p: number): number | null {
    if (values.length === 0) return null;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] as number;
}

admin.get("/v1/admin/queues", async (c) => {
    const { db, at } = await begin(c, "GET /v1/admin/queues");
    const hour = iso(at - 3_600_000);
    const queues = await Promise.all(
        MODES.flatMap((mode) =>
            [true, false].map(async (rated) => ({
                mode,
                rated,
                stats: await c.env.QUEUE.getByName(queueKey(mode, rated))
                    .health()
                    .catch(() => ({ searching: [], waits: [], paceOffers: 0 })),
            })),
        ),
    );
    const searching: QueueHealth["searching"] = [];
    for (const { mode, rated, stats } of queues) {
        const bands = new Set([
            ...stats.searching.map((s) => s.band),
            ...stats.waits.map((w) => w.band),
        ]);
        for (const band of [...bands].sort((a, b) => a - b)) {
            const waits = stats.waits.filter((w) => w.band === band).map((w) => w.ms);
            searching.push({
                mode,
                rated,
                band,
                players: stats.searching.find((s) => s.band === band)?.players ?? 0,
                waitP50Ms: percentile(waits, 0.5),
                waitP95Ms: percentile(waits, 0.95),
            });
        }
    }
    const [share, recent] = await Promise.all([ratedShare(db, hour), colos(db, iso(at - 300_000))]);
    return c.json<QueueHealth>({
        at: iso(at),
        searching,
        share: MODES.map((mode) => {
            const found = share.find((s) => s.mode === mode);
            const pace = queues.find((q) => q.mode === mode && q.rated)?.stats.paceOffers ?? 0;
            return { mode, games: found?.games ?? 0, ghost: found?.ghost ?? 0, pace };
        }),
        duels: recent.map(({ colo, count }) => ({ colo, live: count })),
    });
});

// Config

async function configView(db: Driver): Promise<AdminConfig> {
    const [live, history] = await Promise.all([liveConfig(db), auditsFor(db, "config", 50)]);
    return {
        maintenance: live.maintenance,
        minProtocol: Math.max(1, live.minProtocol ?? PROTOCOL_VERSION),
        protocol: PROTOCOL_VERSION,
        flags: live.flags.map((f) => ({ name: f.name, on: f.on, description: f.reason })),
        history: history.map(auditView),
    };
}

admin.get("/v1/admin/config", async (c) => {
    const { db } = await begin(c, "GET /v1/admin/config");
    return c.json(await configView(db));
});

admin.put("/v1/admin/config", async (c) => {
    const { staff, db, at } = await begin(c, "PUT /v1/admin/config");
    const change = await body<ConfigChange>(c, "PUT /v1/admin/config");
    let data: Record<string, unknown>;
    if (change.key === "maintenance") {
        data = { on: change.on, until: change.until, message: change.message };
    } else if (change.key === "min_protocol") {
        if (change.version > PROTOCOL_VERSION) {
            throw new ApiError(
                "bad_request",
                `No app speaks a protocol above ${PROTOCOL_VERSION} yet.`,
                { field: "version" },
            );
        }
        data = { version: change.version };
    } else {
        check(FlagName, change.name, "name");
        data = { name: change.name, on: change.on };
    }
    await db.query(
        audit({
            staff: staff.email,
            action: `config.${change.key}`,
            target: "config",
            reason: change.reason,
            data,
            at: iso(at),
        }),
    );
    return c.json(await configView(db));
});
