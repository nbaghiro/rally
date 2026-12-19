// Reports, fair-play notices and appeals for players (product.md 5.3 and 5.4), and the checks
// that keep restricted and banned players out of challenges and friend requests. Reports are
// capped at ten a day. A cheating report adds to a fair-play case: it opens a hold when it is
// believable (a second person reporting, a reporter with upheld reports, or a match with a
// suspicion score), and is otherwise reviewed in the report queue. Holds stay silent; the player
// sees only decisions a person made, and can appeal each within 30 days.
import { Hono } from "hono";

import {
    APPEAL_DAYS,
    MAX_REPORTS_PER_DAY,
    type AppealAdd,
    type FairPlay,
    type FairPlayNotice,
    type NoticeKind,
    type ReportAdd,
} from "@rally/contract/reports";
import type { Mode } from "@rally/contract/primitives";
import { neonEmails } from "@rally/db/accounts";
import type { Driver } from "@rally/db/driver";
import { matchRecord } from "@rally/db/matches";
import { isGuest, playerById } from "@rally/db/players";
import {
    appealNote,
    appealsBy,
    cheatingReporters,
    fileReport,
    holdUnlessHeld,
    noticesFor,
    openReportBy,
    reportsAround,
    reportsSince,
    standings,
    upheldBy,
    type NoticeFact,
} from "@rally/db/safety";
import { HOLD_NOISE } from "@rally/rules/suspicion";

import { ApiError, identify, parsed, type App } from "./api.ts";
import { iso, now } from "./clock.ts";
import { readConfig } from "./config.ts";
import { database } from "./database.ts";
import { fairPlayEmail, sendEmail } from "./email.ts";
import type { Env } from "./env.ts";
import { standInEmail } from "./fakes.ts";

const DAY = 86_400_000;

/** Refuses a player who is banned, or restricted from challenges and friend requests. */
export async function expectSocial(db: Driver, playerId: string): Promise<void> {
    const standing = (await standings(db, [playerId])).get(playerId);
    if (standing?.banned) throw new ApiError("forbidden", "This account can't play right now.");
    if (standing?.restricted) {
        throw new ApiError("forbidden", "Challenges and friend requests are off for this account.");
    }
}

/** A player's email address for an account notice, from Neon Auth or the stand-in. */
export async function emailOf(env: Env, db: Driver, playerId: string): Promise<string | null> {
    if (readConfig(env).standIns) return standInEmail(playerId);
    return (await neonEmails(db, [playerId])).get(playerId) ?? null;
}

const KINDS: Record<NoticeFact["source"], NoticeKind | null> = {
    hold: null,
    warn: "warning",
    rename: "rename",
    restrict: "restricted",
    ban: "suspended",
    "rating.reset": "reset",
    "rating.refund": "refund",
};

/** The player's notices from the facts behind them, with any appeal on each. */
export function noticesFrom(
    facts: readonly NoticeFact[],
    appeals: readonly { appeal: string | null; closedAt: string | null; outcome: string | null }[],
    at: number,
): FairPlayNotice[] {
    const notices: FairPlayNotice[] = [];
    for (const fact of facts) {
        const base = KINDS[fact.source];
        if (!base) continue;
        const kind: NoticeKind = base === "suspended" && fact.endsAt === null ? "banned" : base;
        const started = Date.parse(fact.at);
        const ends = fact.endsAt === null ? null : Date.parse(fact.endsAt);
        const instant =
            kind === "warning" || kind === "rename" || kind === "reset" || kind === "refund";
        const until = started + APPEAL_DAYS * DAY;
        const appeal = appeals.find((a) => a.appeal === fact.id);
        notices.push({
            id: fact.id,
            kind,
            at: fact.at,
            endsAt: instant ? null : fact.endsAt,
            active: !instant && started <= at && (ends === null || ends > at),
            mode: (fact.mode as Mode | null) ?? null,
            points: fact.points === null ? null : Math.round(fact.points),
            appealUntil: kind !== "refund" && at < until ? new Date(until).toISOString() : null,
            appeal: appeal
                ? appeal.closedAt === null
                    ? "open"
                    : appeal.outcome === "upheld"
                      ? "upheld"
                      : "dismissed"
                : null,
        });
    }
    return notices;
}

export const safety = new Hono<App>();

safety.post("/v1/reports", async (c) => {
    const me = await identify(c, "POST /v1/reports");
    const input = await parsed<ReportAdd>(c, "POST /v1/reports");
    if (input.subjectId === me.playerId) {
        throw new ApiError("bad_request", "Use an appeal for your own account.");
    }
    const db = database(c.env);
    const at = now();
    const subject = await playerById(db, input.subjectId);
    if (!subject || subject.deletedAt || isGuest(subject)) throw new ApiError("not_found");
    const repeat = await openReportBy(db, me.playerId, subject.id, input.reason);
    if (repeat) return c.json({ id: repeat });
    const filed = await reportsSince(db, me.playerId, iso(at - DAY));
    if (filed >= MAX_REPORTS_PER_DAY) {
        throw new ApiError("report_limit", "Ten reports a day.", { retryAt: iso(at + DAY) });
    }
    let suspicion: number | null = null;
    if (input.matchId) {
        const match = await matchRecord(db, input.matchId);
        const seats = match?.seats ?? [];
        const theirs = seats.find((s) => s.playerId === subject.id);
        if (!theirs || !seats.some((s) => s.playerId === me.playerId)) {
            throw new ApiError("bad_request", "You both need to have played that match.", {
                field: "matchId",
            });
        }
        suspicion = theirs.suspicion;
    }
    const id = crypto.randomUUID();
    const statements = [
        fileReport({
            id,
            reporterId: me.playerId,
            subjectId: subject.id,
            matchId: input.matchId ?? null,
            reason: input.reason,
            note: input.note?.trim() || null,
            at: iso(at),
        }),
    ];
    if (input.reason === "cheating") {
        const [others, upheld] = await Promise.all([
            cheatingReporters(db, subject.id, iso(at)),
            upheldBy(db, me.playerId),
        ]);
        const believable = others >= 1 || upheld > 0 || (suspicion ?? 0) > HOLD_NOISE;
        if (believable) statements.push(holdUnlessHeld(subject.id, "Cheating reports", iso(at)));
    }
    await db.transaction(statements);
    return c.json({ id });
});

safety.get("/v1/fair-play", async (c) => {
    const me = await identify(c, "GET /v1/fair-play");
    const db = database(c.env);
    const at = now();
    const [facts, appeals, reports] = await Promise.all([
        noticesFor(db, me.playerId),
        appealsBy(db, me.playerId),
        reportsAround(db, me.playerId),
    ]);
    const recent = at - 90 * DAY;
    return c.json<FairPlay>({
        notices: noticesFrom(facts, appeals, at),
        reports: reports.filed
            .filter((r) => Date.parse(r.at) >= recent)
            .map((r) => ({
                id: r.id,
                subject: r.subject,
                reason: r.reason,
                at: r.at,
                closed: r.closedAt !== null,
            })),
    });
});

safety.post("/v1/fair-play/appeals", async (c) => {
    const me = await identify(c, "POST /v1/fair-play/appeals");
    const input = await parsed<AppealAdd>(c, "POST /v1/fair-play/appeals");
    const db = database(c.env);
    const at = now();
    const [facts, appeals] = await Promise.all([
        noticesFor(db, me.playerId),
        appealsBy(db, me.playerId),
    ]);
    const notice = noticesFrom(facts, appeals, at).find((n) => n.id === input.notice);
    if (!notice) throw new ApiError("not_found", "No such decision on this account.");
    if (!notice.appealUntil) {
        throw new ApiError("conflict", "This decision can no longer be appealed.");
    }
    const existing = appeals.find((a) => a.appeal === notice.id);
    if (existing) return c.json({ id: existing.id });
    const id = crypto.randomUUID();
    await db.query(
        fileReport({
            id,
            reporterId: me.playerId,
            subjectId: me.playerId,
            matchId: null,
            reason: "other",
            note: appealNote(notice.id, input.note),
            at: iso(at),
        }),
    );
    if (me.email) {
        const email = fairPlayEmail({
            to: me.email,
            decision: "appeal",
            siteUrl: readConfig(c.env).siteUrl,
            caseId: id,
        });
        c.executionCtx.waitUntil(sendEmail(c.env, email).catch(() => undefined));
    }
    return c.json({ id });
});
