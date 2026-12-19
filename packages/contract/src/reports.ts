import { z } from "zod";

import { MatchId, PlayerId } from "./primitives.ts";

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
