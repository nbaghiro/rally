// The sign-in routes under /v1/auth: the Neon Auth proxy for email codes, Google and Apple by
// redirect with the one-time handoff, native Apple behind APPLE_SIGN_IN, refresh and sign-out,
// and the `send.otp` webhook that emails the code (plan.md "Sign-in with Neon Auth").
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";

import {
    NeonOtpWebhook,
    type AppleNative,
    type EmailStart,
    type EmailVerify,
    type Handoff,
    type Refresh,
    type Session,
    type SignOut,
    type SocialStart,
    type Token,
} from "@rally/contract/auth";
import { PlayerId } from "@rally/contract/primitives";
import { PRODUCT } from "@rally/brand/product";
import { cancelDeletion, mergeGuest } from "@rally/db/accounts";
import type { Statement } from "@rally/db/driver";
import { isGuest, playerById } from "@rally/db/players";

import { ApiError, errorResponse, parsed, queried, type App } from "./api.ts";
import { exchangeAppleCode } from "./apple.ts";
import { verifyToken } from "./auth.ts";
import { now } from "./clock.ts";
import { readConfig } from "./config.ts";
import { database } from "./database.ts";
import { minutesLeft, sendEmail, signInEmail } from "./email.ts";
import type { Env } from "./env.ts";
import {
    NeonAuth,
    VERIFIER_PARAM,
    verifyNeonWebhook,
    type SignedIn,
    type SocialProvider,
} from "./neon.ts";

/** How long the handoff code from a Google or Apple redirect can be redeemed. */
export const HANDOFF_MS = 60_000;
const REDIRECT_SECONDS = 600;
const STATE_COOKIE = "rally_auth_state";
const CHALLENGE_COOKIE = "rally_auth_challenge";
const COOKIE_PATH = "/v1/auth";

function random(bytes = 24): string {
    let text = "";
    for (const byte of crypto.getRandomValues(new Uint8Array(bytes))) {
        text += String.fromCharCode(byte);
    }
    return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function sameText(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

/** The Neon client, with the webhook delivered straight to our handler for the stand-in. */
export function neonFor(env: Env): NeonAuth {
    return new NeonAuth(env, (request) => receiveNeonWebhook(env, request));
}

/** Handles Neon's `send.otp`: checks the signature, then emails the code and the link. */
export async function receiveNeonWebhook(env: Env, request: Request): Promise<Response> {
    const body = await verifyNeonWebhook(env, request);
    if (body === null) return errorResponse("unauthorized", "The webhook signature didn't check.");
    const event = NeonOtpWebhook.safeParse(body);
    if (!event.success) return new Response(null, { status: 204 });
    const { user, event_data: data, event_id: id } = event.data;
    if (data.delivery_preference === "sms" || !user.email) {
        return new Response(null, { status: 204 });
    }
    await sendEmail(
        env,
        signInEmail({
            to: user.email,
            code: data.otp_code,
            siteUrl: readConfig(env).siteUrl,
            minutes: minutesLeft(data.expires_at, now()),
            eventId: id,
        }),
    );
    return new Response(null, { status: 204 });
}

/** The guest behind a guest JWT, if it is still a guest. */
export async function guestFrom(env: Env, jwt: string | undefined, accountId: string) {
    if (!jwt) return null;
    const known = await verifyToken(env, jwt);
    if (!known?.guest || known.playerId === accountId) return null;
    const guest = await playerById(database(env), known.playerId);
    return guest && isGuest(guest) && !guest.deletedAt ? guest.id : null;
}

/**
 * Turns a Neon session into Rally's reply. An account with a profile signs straight in: a pending
 * deletion is cancelled and a guest on the device merges into it. A new account still needs the
 * age gate and a username, which `/v1/auth/sign-up` takes along with the guest.
 */
export async function finishSignIn(
    env: Env,
    signed: SignedIn,
    guestJwt: string | undefined,
): Promise<Session> {
    const db = database(env);
    const id = signed.user.id;
    const player = await playerById(db, id);
    const complete = player !== null && !isGuest(player);
    let merged = false;
    if (complete) {
        const statements: Statement[] = [];
        if (player.deletedAt) statements.push(cancelDeletion(id));
        const guest = await guestFrom(env, guestJwt, id);
        if (guest) {
            statements.push(...mergeGuest(guest, id));
            merged = true;
        }
        if (statements.length > 0) await db.transaction(statements);
    }
    return {
        jwt: signed.jwt,
        expiresAt: signed.jwtExpiresAt,
        session: signed.token,
        playerId: id,
        needsProfile: !complete,
        merged,
    };
}

function secure(c: Context<App>): boolean {
    return new URL(c.req.url).protocol === "https:";
}

/**
 * Where a redirect sign-in ends: the app's scheme, or the web player, which this Worker serves
 * under /play on the same origin the sign-in started from.
 */
function landing(c: Context<App>, to: string | undefined, params: Record<string, string>): string {
    const query = new URLSearchParams(params).toString();
    if (to === "web") return `${new URL("/play/auth", c.req.url).toString()}?${query}`;
    return `${PRODUCT.scheme}://auth?${query}`;
}

export const signin = new Hono<App>();

signin.post("/v1/auth/email/start", async (c) => {
    const { email } = await parsed<EmailStart>(c, "POST /v1/auth/email/start");
    await neonFor(c.env).sendCode(email.toLowerCase());
    return c.body(null, 204);
});

signin.post("/v1/auth/email/verify", async (c) => {
    const input = await parsed<EmailVerify>(c, "POST /v1/auth/email/verify");
    const signed = await neonFor(c.env).signInWithCode(input.email.toLowerCase(), input.code);
    return c.json<Session>(await finishSignIn(c.env, signed, input.guest));
});

async function startSocial(c: Context<App>, provider: SocialProvider) {
    const key = provider === "google" ? "GET /v1/auth/google/start" : "GET /v1/auth/apple/start";
    const { to } = queried<SocialStart>(c, key);
    const state = random();
    const callback = new URL(`/v1/auth/${provider}/callback`, c.req.url);
    callback.searchParams.set("state", state);
    callback.searchParams.set("to", to);
    const { url, challenge } = await neonFor(c.env).startSocial(provider, callback.toString());
    const options = {
        httpOnly: true,
        secure: secure(c),
        sameSite: "Lax" as const,
        path: COOKIE_PATH,
        maxAge: REDIRECT_SECONDS,
    };
    setCookie(c, STATE_COOKIE, state, options);
    setCookie(c, CHALLENGE_COOKIE, challenge, options);
    return c.redirect(url, 302);
}

async function finishSocial(c: Context<App>) {
    const to = c.req.query("to");
    const state = c.req.query("state") ?? "";
    const expected = getCookie(c, STATE_COOKIE) ?? "";
    const challenge = getCookie(c, CHALLENGE_COOKIE) ?? "";
    deleteCookie(c, STATE_COOKIE, { path: COOKIE_PATH });
    deleteCookie(c, CHALLENGE_COOKIE, { path: COOKIE_PATH });
    if (!state || !expected || !sameText(state, expected)) {
        return c.redirect(landing(c, to, { error: "failed" }), 302);
    }
    if (c.req.query("error")) {
        return c.redirect(landing(c, to, { error: "cancelled" }), 302);
    }
    const verifier = c.req.query(VERIFIER_PARAM);
    const signed = verifier ? await neonFor(c.env).finishSocial(verifier, challenge) : null;
    if (!signed) return c.redirect(landing(c, to, { error: "failed" }), 302);
    const code = `${signed.user.id}.${random()}`;
    await c.env.PLAYER.getByName(signed.user.id).keep(
        `handoff:${code}`,
        signed.token,
        now() + HANDOFF_MS,
    );
    return c.redirect(landing(c, to, { handoff: code }), 302);
}

signin.get("/v1/auth/google/start", (c) => startSocial(c, "google"));
signin.get("/v1/auth/apple/start", (c) => startSocial(c, "apple"));
signin.get("/v1/auth/google/callback", (c) => finishSocial(c));
signin.get("/v1/auth/apple/callback", (c) => finishSocial(c));

signin.post("/v1/auth/handoff", async (c) => {
    const input = await parsed<Handoff>(c, "POST /v1/auth/handoff");
    const owner = PlayerId.safeParse(input.code.split(".")[0]);
    if (!owner.success) throw new ApiError("handoff_expired");
    const token = await c.env.PLAYER.getByName(owner.data).take(`handoff:${input.code}`);
    const signed = token ? await neonFor(c.env).session(token) : null;
    if (!signed) throw new ApiError("handoff_expired");
    return c.json<Session>(await finishSignIn(c.env, signed, input.guest));
});

signin.post("/v1/auth/apple/native", async (c) => {
    if (readConfig(c.env).appleSignIn !== "native") {
        throw new ApiError("not_found", "Native Apple sign-in is off; use the redirect.");
    }
    const input = await parsed<AppleNative>(c, "POST /v1/auth/apple/native");
    const signed = await neonFor(c.env).signInWithIdToken(input.idToken, input.nonce);
    if (input.authorizationCode) {
        const grant = await exchangeAppleCode(c.env, input.authorizationCode);
        await c.env.PLAYER.getByName(signed.user.id).keepApple(grant);
    }
    return c.json<Session>(await finishSignIn(c.env, signed, input.guest));
});

signin.post("/v1/auth/refresh", async (c) => {
    const { session } = await parsed<Refresh>(c, "POST /v1/auth/refresh");
    const signed = await neonFor(c.env).session(session);
    if (!signed) throw new ApiError("session_expired");
    return c.json<Token>({ jwt: signed.jwt, expiresAt: signed.jwtExpiresAt });
});

signin.post("/v1/auth/sign-out", async (c) => {
    const { session, everywhere } = await parsed<SignOut>(c, "POST /v1/auth/sign-out");
    const neon = neonFor(c.env);
    if (everywhere) await neon.signOutEverywhere(session);
    else await neon.signOut(session);
    return c.body(null, 204);
});

signin.post("/v1/auth/neon/webhook", (c) => receiveNeonWebhook(c.env, c.req.raw));
