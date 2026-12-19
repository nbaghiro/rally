// Sign in with Apple's REST API, for the two things Neon Auth doesn't do for us: exchanging the
// native button's authorization code for a refresh token, and revoking refresh tokens when an
// account is deleted, which Apple requires. With the stand-ins on it talks to the Apple pages on
// the fakes server instead.
import { importPKCS8, SignJWT } from "jose";

import { appId } from "@rally/brand/product";

import { now } from "./clock.ts";
import { readConfig } from "./config.ts";
import type { Env } from "./env.ts";

const APPLE = "https://appleid.apple.com";

/** A refresh token and the client id Apple issued it to, which the revoke call must repeat. */
export type AppleGrant = { refreshToken: string; clientId: string };

export class AppleFailed extends Error {}

function endpoint(env: Env, path: "/auth/token" | "/auth/revoke"): string {
    if (readConfig(env).standIns) {
        return `${(env.FAKES_URL?.trim() || "http://localhost:9509").replace(/\/$/, "")}/apple${path}`;
    }
    return `${APPLE}${path}`;
}

/** The bundle id the native button signs in as. */
export function nativeClientId(env: Env): string {
    return appId(env.RALLY_APP_ID);
}

/** The Services ID that Neon Auth's web redirect signs in as. */
export function webClientId(env: Env): string {
    return env.APPLE_SERVICES_ID?.trim() || `${appId(env.RALLY_APP_ID)}.web`;
}

/**
 * The client secret Apple asks for: an ES256 JWT signed with the team's Sign in with Apple key,
 * valid for 5 minutes here (Apple allows up to 6 months).
 */
async function clientSecret(env: Env, clientId: string): Promise<string> {
    const pem = env.APPLE_PRIVATE_KEY?.trim();
    const team = env.APPLE_TEAM_ID?.trim();
    const kid = env.APPLE_KEY_ID?.trim();
    if (!pem || !team || !kid) {
        if (readConfig(env).standIns) return "rally-local-apple-client-secret";
        throw new AppleFailed("APPLE_PRIVATE_KEY, APPLE_TEAM_ID and APPLE_KEY_ID are needed.");
    }
    const key = await importPKCS8(pem.replace(/\\n/g, "\n"), "ES256");
    const issued = Math.floor(now() / 1000);
    return new SignJWT({})
        .setProtectedHeader({ alg: "ES256", kid })
        .setIssuer(team)
        .setIssuedAt(issued)
        .setExpirationTime(issued + 300)
        .setAudience(APPLE)
        .setSubject(clientId)
        .sign(key);
}

/** Swaps the native button's one-time authorization code for Apple's refresh token. */
export async function exchangeAppleCode(env: Env, code: string): Promise<AppleGrant> {
    const clientId = nativeClientId(env);
    const response = await fetch(endpoint(env, "/auth/token"), {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            client_id: clientId,
            client_secret: await clientSecret(env, clientId),
            code,
            grant_type: "authorization_code",
        }),
    });
    const body = (await response.json().catch(() => ({}))) as { refresh_token?: string };
    if (!response.ok || !body.refresh_token) {
        throw new AppleFailed(`Apple's token endpoint answered ${response.status}.`);
    }
    return { refreshToken: body.refresh_token, clientId };
}

/** Revokes a refresh token, which also ends the app's access in the person's Apple ID settings. */
export async function revokeApple(env: Env, grant: AppleGrant): Promise<void> {
    const response = await fetch(endpoint(env, "/auth/revoke"), {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            client_id: grant.clientId,
            client_secret: await clientSecret(env, grant.clientId),
            token: grant.refreshToken,
            token_type_hint: "refresh_token",
        }),
    });
    if (!response.ok) throw new AppleFailed(`Apple's revoke endpoint answered ${response.status}.`);
}
