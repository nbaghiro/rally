import { z } from "zod";

import { PROTOCOL } from "./protocol.ts";

/** `GET /v1/health`. It never touches Postgres, so Neon can scale to zero while nobody plays. */
export const Health = z.object({
    ok: z.literal(true),
    service: z.literal("rally"),
    protocol: z.literal(PROTOCOL),
    standIns: z.boolean(),
});

export type Health = z.infer<typeof Health>;
