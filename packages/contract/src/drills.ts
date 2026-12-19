import { z } from "zod";

import { Mode } from "./primitives.ts";

/**
 * `POST /v1/drills`: finished practice sessions and pace lines, uploaded when online. The id is
 * made on the device, so a repeated upload is ignored.
 */
export const DrillUpload = z.object({
    id: z.uuid(),
    mode: Mode,
    /** Null for a mixed drill or a pace line. */
    template: z.number().int().nonnegative().nullable(),
    startedAt: z.iso.datetime({ offset: true }),
    /** Milliseconds per question; null for a miss. */
    ms: z.array(z.number().int().nonnegative().nullable()).min(1).max(400),
});
export type DrillUpload = z.infer<typeof DrillUpload>;

export const DrillBatch = z.object({ drills: z.array(DrillUpload).min(1).max(50) });
export type DrillBatch = z.infer<typeof DrillBatch>;

export const DrillBatchReply = z.object({ stored: z.number().int().nonnegative() });
