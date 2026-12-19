import { SELF } from "cloudflare:test";
import { SignJWT, decodeJwt } from "jose";
import { describe, expect, it } from "vitest";

import { devKey, signGuest, verifyToken } from "./auth.ts";
import { makePlayer, post, env } from "./client.workerd.ts";
import { STAND_IN_KID, signStandIn } from "./fakes.ts";

describe("tokens", () => {
    it("accepts a stand-in Neon token and a guest token", async () => {
        const neon = await signStandIn(env, "6b8f0c1e-6a4e-4f6c-9a43-6b2b7c1d2e3f");
        expect(await verifyToken(env, neon.jwt)).toEqual({
            playerId: "6b8f0c1e-6a4e-4f6c-9a43-6b2b7c1d2e3f",
            guest: false,
            email: null,
        });
        const guest = await signGuest(env, "0f1e2d3c-4b5a-4968-8776-655443322110");
        expect(await verifyToken(env, guest.jwt)).toMatchObject({ guest: true });
    });

    it("refuses expired tokens, the wrong issuer and an unknown key", async () => {
        const expired = await signStandIn(env, "6b8f0c1e-6a4e-4f6c-9a43-6b2b7c1d2e3f", {}, -60);
        expect(await verifyToken(env, expired.jwt)).toBeNull();
        const { privateKey } = await devKey(
            "rally neon auth stand-in, development only",
            STAND_IN_KID,
        );
        const wrongIssuer = await new SignJWT({})
            .setProtectedHeader({ alg: "EdDSA", kid: STAND_IN_KID })
            .setIssuer("https://elsewhere.example")
            .setAudience("http://localhost:9501")
            .setSubject("6b8f0c1e-6a4e-4f6c-9a43-6b2b7c1d2e3f")
            .setExpirationTime("10m")
            .sign(privateKey);
        expect(await verifyToken(env, wrongIssuer)).toBeNull();
        const stranger = await devKey("someone else", "stranger-1");
        const unknownKid = await new SignJWT({})
            .setProtectedHeader({ alg: "EdDSA", kid: "stranger-1" })
            .setIssuer("http://localhost:9501")
            .setAudience("http://localhost:9501")
            .setSubject("6b8f0c1e-6a4e-4f6c-9a43-6b2b7c1d2e3f")
            .setExpirationTime("10m")
            .sign(stranger.privateKey);
        expect(await verifyToken(env, unknownKid)).toBeNull();
        expect(await verifyToken(env, "not.a.token")).toBeNull();
    });

    it("starts a guest and refreshes the same guest", async () => {
        const first = (await (await post("/v1/auth/guest", {})).json()) as {
            jwt: string;
            playerId: string;
        };
        expect(decodeJwt(first.jwt).iss).toBe("rally-guest");
        const again = (await (await post("/v1/auth/guest", { jwt: first.jwt })).json()) as {
            playerId: string;
        };
        expect(again.playerId).toBe(first.playerId);
    });

    it("keeps guests out of account routes and sockets need a token", async () => {
        const guest = (await (await post("/v1/auth/guest", {})).json()) as { jwt: string };
        const room = await post(
            "/v1/rooms",
            { settings: { mode: "sprint", rated: false } },
            guest.jwt,
        );
        expect(room.status).toBe(403);
        const live = await SELF.fetch("http://localhost:9501/v1/live", {
            headers: { upgrade: "websocket" },
        });
        expect(live.status).toBe(401);
        const player = await makePlayer();
        expect(player.jwt.split(".")).toHaveLength(3);
    });
});
