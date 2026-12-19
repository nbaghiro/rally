// First-party analytics (`POST /v1/events`). A player who turned analytics off in Settings is
// stored nothing, even if an old build still sends.
import { Hono } from "hono";

import { Settings } from "@rally/contract/account";
import type { EventBatch } from "@rally/contract/events";
import { saveEvents } from "@rally/db/events";
import { playerById, type Player } from "@rally/db/players";

import { identify, parsed, type App } from "./api.ts";
import { database } from "./database.ts";

/** Product analytics are on unless the player turned them off in Settings. */
export function analyticsOn(player: Pick<Player, "settings">): boolean {
    const settings = Settings.safeParse(player.settings ?? {});
    return settings.success ? settings.data.privacy.analytics : true;
}

export const events = new Hono<App>();

events.post("/v1/events", async (c) => {
    const me = await identify(c, "POST /v1/events");
    const batch = await parsed<EventBatch>(c, "POST /v1/events");
    const db = database(c.env);
    const player = await playerById(db, me.playerId);
    if (player && !player.deletedAt && analyticsOn(player)) {
        await db.query(
            saveEvents(
                batch.events.map((e) => ({
                    playerId: player.id,
                    name: e.name,
                    props: e.props,
                    at: e.at,
                })),
            ),
        );
    }
    return c.body(null, 204);
});
