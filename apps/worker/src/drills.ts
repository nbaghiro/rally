// Practice drills and pace lines uploaded when the device is online (`POST /v1/drills`). The id
// is made on the device, so a repeated upload is ignored. Start times are clamped to the last 7
// days and never later than now, so a changed device clock can't move drill XP around.
import { Hono } from "hono";

import type { DrillBatch } from "@rally/contract/drills";
import { saveDrill } from "@rally/db/progress";

import { identify, parsed, type App } from "./api.ts";
import { iso, now } from "./clock.ts";
import { database } from "./database.ts";
import { enrol } from "./league.ts";

export const DRILL_WINDOW_MS = 7 * 86_400_000;

export function clampStart(startedAt: string, at: number): string {
    const t = Date.parse(startedAt);
    return iso(Math.min(at, Math.max(at - DRILL_WINDOW_MS, Number.isFinite(t) ? t : at)));
}

export const drills = new Hono<App>();

drills.post("/v1/drills", async (c) => {
    const me = await identify(c, "POST /v1/drills");
    const { drills: batch } = await parsed<DrillBatch>(c, "POST /v1/drills");
    const db = database(c.env);
    const at = now();
    const results = await db.transaction(
        batch.map((d) =>
            saveDrill({
                id: d.id,
                playerId: me.playerId,
                mode: d.mode,
                template: d.template,
                startedAt: clampStart(d.startedAt, at),
                ms: d.ms,
            }),
        ),
    );
    const stored = results.reduce((sum, r) => sum + r.rowCount, 0);
    if (stored > 0 && !me.guest) await enrol(db, me.playerId, at).catch(() => false);
    return c.json({ stored });
});
