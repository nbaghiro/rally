// The stand-in for Neon Auth, on only with RALLY_STAND_INS=1. It signs account tokens with a fixed
// development key and serves the key set at `/fake/neon/.well-known/jwks.json`, which is where
// NEON_AUTH_BASE_URL points locally, so tokens are verified by the same code as in production.
import { SignJWT } from "jose";

import { now } from "./clock.ts";
import { readConfig } from "./config.ts";
import type { Env } from "./env.ts";
import { devKey } from "./auth.ts";

export const STAND_IN_PATH = "/fake/neon";
export const STAND_IN_KID = "stand-in-1";
/** Neon's JWT plugin issues tokens for 15 minutes. */
export const NEON_JWT_SECONDS = 15 * 60;

let pair: ReturnType<typeof devKey> | null = null;

function standInKey() {
    pair ??= devKey("rally neon auth stand-in, development only", STAND_IN_KID);
    return pair;
}

function standInBase(env: Env): string {
    return env.NEON_AUTH_BASE_URL?.trim() || `http://localhost:9501${STAND_IN_PATH}`;
}

/** An account JWT the way Neon issues it: EdDSA, `iss` and `aud` the Auth URL's origin. */
export async function signStandIn(
    env: Env,
    playerId: string,
    claims: Record<string, unknown> = {},
    seconds = NEON_JWT_SECONDS,
): Promise<{ jwt: string; exp: number }> {
    if (!readConfig(env).standIns) throw new Error("The Neon Auth stand-in is off.");
    const { privateKey } = await standInKey();
    const origin = new URL(standInBase(env)).origin;
    const issuedAt = Math.floor(now() / 1000);
    const exp = issuedAt + seconds;
    const jwt = await new SignJWT(claims)
        .setProtectedHeader({ alg: "EdDSA", kid: STAND_IN_KID })
        .setIssuer(origin)
        .setAudience(origin)
        .setSubject(playerId)
        .setIssuedAt(issuedAt)
        .setExpirationTime(exp)
        .sign(privateKey);
    return { jwt, exp };
}

/** Answers a request under `/fake/neon`. */
export async function standInNeon(env: Env, request: Request): Promise<Response> {
    if (!readConfig(env).standIns) {
        return Response.json({ code: "not_found", message: "No such route." }, { status: 404 });
    }
    const path = new URL(request.url).pathname.slice(STAND_IN_PATH.length);
    if (request.method === "GET" && path === "/.well-known/jwks.json") {
        return Response.json({ keys: [(await standInKey()).jwk] });
    }
    return Response.json(
        { code: "NOT_FOUND", message: "No such stand-in route." },
        { status: 404 },
    );
}
