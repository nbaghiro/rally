import { z } from "zod";

import { MatchId, Mode, PlayerId } from "./primitives.ts";
import { IsoTime } from "./protocol.ts";

/** `POST /v1/reports`: up to 10 a day per player. */
export const MAX_REPORTS_PER_DAY = 10;

export const ReportReason = z.enum(["cheating", "username", "harassment", "other"]);
export type ReportReason = z.infer<typeof ReportReason>;

export const ReportAdd = z
    .object({
        subjectId: PlayerId,
        matchId: MatchId.optional(),
        reason: ReportReason,
        note: z.string().trim().max(500).optional(),
    })
    .refine((report) => report.reason !== "other" || (report.note ?? "").length > 0, {
        message: "A report for another reason needs a note",
        path: ["note"],
    });
export type ReportAdd = z.infer<typeof ReportAdd>;

export const ReportReply = z.object({ id: z.uuid() });

/** An appeal must reach us within 30 days of the decision (product.md 5.4). */
export const APPEAL_DAYS = 30;

/**
 * A decision a person on our team made about the player's account, or a rating refund after an
 * opponent was found cheating. Fair-play holds are never shown (product.md 5.4).
 */
export const NoticeKind = z.enum([
    "warning",
    "rename",
    "restricted",
    "suspended",
    "banned",
    "reset",
    "refund",
]);
export type NoticeKind = z.infer<typeof NoticeKind>;

export const FairPlayNotice = z.object({
    /** The sanction or audit entry behind it, which an appeal names. */
    id: z.uuid(),
    kind: NoticeKind,
    at: IsoTime,
    /** When a restriction or suspension ends; null when it is permanent or instant. */
    endsAt: IsoTime.nullable(),
    /** Still in force: a running restriction or ban. */
    active: z.boolean(),
    /** The mode of a reset or refund. */
    mode: Mode.nullable(),
    /** Rating points given back by a refund. */
    points: z.number().nullable(),
    /** The last moment to appeal; null when it can't be appealed (a refund) or the time passed. */
    appealUntil: IsoTime.nullable(),
    /** The appeal on this decision, if the player made one. */
    appeal: z.enum(["open", "upheld", "dismissed"]).nullable(),
});
export type FairPlayNotice = z.infer<typeof FairPlayNotice>;

/** A report the player filed, without the outcome (product.md 5.3). */
export const FiledReport = z.object({
    id: z.uuid(),
    subject: z.string().nullable(),
    reason: ReportReason,
    at: IsoTime,
    closed: z.boolean(),
});
export type FiledReport = z.infer<typeof FiledReport>;

/** `GET /v1/fair-play`: the player's notices, newest first, and the reports they filed. */
export const FairPlay = z.object({
    notices: z.array(FairPlayNotice),
    reports: z.array(FiledReport),
});
export type FairPlay = z.infer<typeof FairPlay>;

/** `POST /v1/fair-play/appeals`: one open appeal per decision, reviewed by someone else. */
export const AppealAdd = z.object({
    notice: z.uuid(),
    note: z.string().trim().min(10).max(1000),
});
export type AppealAdd = z.infer<typeof AppealAdd>;
