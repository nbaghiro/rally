// Devices: one row per install, registered on launch and when the push token changes, with the
// App Attest or Play Integrity verdict when the app sends evidence (plan.md "Anti-cheat hooks").
import { Hono } from "hono";

import type { DeviceRegister } from "@rally/contract/devices";
import { PlayerId } from "@rally/contract/primitives";
import { saveDevice } from "@rally/db/players";

import { ApiError, identify, parsed, type App } from "./api.ts";
import { now } from "./clock.ts";
import { database } from "./database.ts";
import { verdictFor, type Verdict } from "./integrity.ts";

/** How long an App Attest challenge can be used. */
export const CHALLENGE_MS = 5 * 60 * 1000;

function challengeText(): string {
    let text = "";
    for (const byte of crypto.getRandomValues(new Uint8Array(32)))
        text += String.fromCharCode(byte);
    return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const devices = new Hono<App>();

devices.post("/v1/devices/challenge", async (c) => {
    const me = await identify(c, "POST /v1/devices/challenge");
    const challenge = challengeText();
    await c.env.PLAYER.getByName(me.playerId).keep(
        `attest:${challenge}`,
        "1",
        now() + CHALLENGE_MS,
    );
    return c.json({ challenge });
});

devices.put("/v1/devices/:id", async (c) => {
    const me = await identify(c, "PUT /v1/devices/:id");
    const id = PlayerId.safeParse(c.req.param("id"));
    if (!id.success) throw new ApiError("bad_request", "The install id must be a UUID.");
    const input = await parsed<DeviceRegister>(c, "PUT /v1/devices/:id");
    const evidence = input.integrity;
    if (evidence) {
        const fits =
            (evidence.kind === "app-attest" && input.platform === "ios") ||
            (evidence.kind === "play-integrity" && input.platform === "android");
        if (!fits) throw new ApiError("bad_request", "That evidence doesn't match the platform.");
    }
    let verdict: Verdict | null = null;
    if (evidence) {
        let issued: string | null = null;
        if (evidence.kind === "app-attest") {
            const kept = await c.env.PLAYER.getByName(me.playerId).take(
                `attest:${evidence.challenge}`,
            );
            issued = kept ? evidence.challenge : null;
        }
        verdict = await verdictFor(c.env, evidence, issued);
    }
    await database(c.env).query(
        saveDevice({
            id: id.data,
            playerId: me.playerId,
            platform: input.platform,
            pushToken: input.pushToken,
            version: input.version,
            integrity: verdict === "passed" || verdict === "failed" ? verdict : null,
        }),
    );
    return c.json({ integrity: verdict });
});
