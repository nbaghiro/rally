import { createExecutionContext, SELF } from "cloudflare:test";
import { decodeJwt } from "jose";
import { afterEach, describe, expect, it } from "vitest";

import { DEMO_ACCOUNTS } from "@rally/db/demo";

import { FAKES, call, env, freshEmail, mailTo, resetClock } from "./client.workerd.ts";
import { signStandInWebhook } from "./fakes.ts";
import worker from "./index.ts";

type Session = {
    jwt: string;
    expiresAt: string;
    session: string;
    playerId: string;
    needsProfile: boolean;
    merged: boolean;
};

afterEach(() => resetClock());

async function emailSignIn(email: string, extra: Record<string, unknown> = {}): Promise<Session> {
    const started = await call("POST", "/v1/auth/email/start", { body: { email } });
    expect(started.status).toBe(204);
    const verified = await call("POST", "/v1/auth/email/verify", {
        body: { email, code: "000000", ...extra },
    });
    expect(verified.status).toBe(200);
    return (await verified.json()) as Session;
}

function cookiesFrom(response: Response): string {
    return response.headers
        .getSetCookie()
        .map((line) => line.split(";")[0] ?? "")
        .join("; ");
}

/** Google or Apple by redirect, through the stand-in pages on the fakes server. */
async function redirectSignIn(
    provider: "google" | "apple",
    email: string,
    to: "app" | "web" = "app",
): Promise<string> {
    const start = await call("GET", `/v1/auth/${provider}/start?to=${to}`);
    expect(start.status).toBe(302);
    const authorize = new URL(start.headers.get("location") ?? "");
    expect(authorize.origin).toBe(FAKES);
    const form = new URLSearchParams(authorize.searchParams);
    form.set("email", email);
    const page = await fetch(authorize, {
        method: "POST",
        body: form,
        redirect: "manual",
    });
    expect(page.status).toBe(302);
    const neonCallback = page.headers.get("location") ?? "";
    expect(neonCallback).toContain(`/fake/neon/callback/${provider}`);
    const back = await SELF.fetch(neonCallback, { redirect: "manual" });
    const ours = back.headers.get("location") ?? "";
    expect(ours).toContain(`/v1/auth/${provider}/callback`);
    expect(ours).toContain("neon_auth_session_verifier=");
    const landed = await SELF.fetch(ours, {
        redirect: "manual",
        headers: { cookie: cookiesFrom(start) },
    });
    expect(landed.status).toBe(302);
    return landed.headers.get("location") ?? "";
}

describe("email code sign-in", () => {
    it("emails a code and a link through the webhook, and signs a new address in", async () => {
        const email = freshEmail("code");
        const session = await emailSignIn(email);
        expect(session).toMatchObject({ needsProfile: true, merged: false });
        expect(decodeJwt(session.jwt)).toMatchObject({ sub: session.playerId, email });
        const lifetime = Date.parse(session.expiresAt) - Date.now();
        expect(lifetime).toBeGreaterThan(14 * 60_000);
        expect(lifetime).toBeLessThanOrEqual(15 * 60_000);
        const mail = await mailTo(email);
        expect(mail.subject).toBe("000000 is your Rally sign-in code");
        expect(mail.text).toContain("Your Rally sign-in code is 000000.");
        expect(mail.text).toContain(
            `http://rally.localhost/auth?code=000000&email=${encodeURIComponent(email)}`,
        );
        expect(mail.text).toContain("expires in 5 minutes");
        expect(mail.text).not.toContain("—");
    });

    it("refuses a wrong code, then locks the code after five tries", async () => {
        const email = freshEmail("wrong");
        await call("POST", "/v1/auth/email/start", { body: { email } });
        const codes: string[] = [];
        for (let i = 0; i < 6; i++) {
            const reply = await call("POST", "/v1/auth/email/verify", {
                body: { email, code: "123456" },
            });
            codes.push(((await reply.json()) as { error: { code: string } }).error.code);
        }
        expect(codes.slice(0, 5)).toEqual(Array(5).fill("code_invalid"));
        expect(codes[5]).toBe("too_many_attempts");
    });

    it("signs a demo address in as its demo account", async () => {
        const session = await emailSignIn(DEMO_ACCOUNTS.amara.email);
        expect(session.playerId).toBe(DEMO_ACCOUNTS.amara.id);
    });

    it("refreshes the JWT with the session token and stops after sign-out", async () => {
        const session = await emailSignIn(freshEmail("refresh"));
        const refreshed = await call("POST", "/v1/auth/refresh", {
            body: { session: session.session },
        });
        expect(refreshed.status).toBe(200);
        const token = (await refreshed.json()) as { jwt: string };
        expect(decodeJwt(token.jwt).sub).toBe(session.playerId);
        const out = await call("POST", "/v1/auth/sign-out", { body: { session: session.session } });
        expect(out.status).toBe(204);
        const after = await call("POST", "/v1/auth/refresh", {
            body: { session: session.session },
        });
        expect(after.status).toBe(401);
        expect(((await after.json()) as { error: { code: string } }).error.code).toBe(
            "session_expired",
        );
    });

    it("signs out of every device at once", async () => {
        const email = freshEmail("everywhere");
        const a = await emailSignIn(email);
        const b = await emailSignIn(email);
        await call("POST", "/v1/auth/sign-out", {
            body: { session: a.session, everywhere: true },
        });
        const refreshB = await call("POST", "/v1/auth/refresh", { body: { session: b.session } });
        expect(refreshB.status).toBe(401);
    });
});

describe("the send.otp webhook", () => {
    const body = (email: string) =>
        JSON.stringify({
            event_id: crypto.randomUUID(),
            event_type: "send.otp",
            timestamp: new Date().toISOString(),
            user: { email },
            event_data: {
                otp_code: "482913",
                otp_type: "sign-in",
                delivery_preference: "email",
                expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
            },
        });

    it("sends the email for a signed delivery", async () => {
        const email = freshEmail("hook");
        const raw = body(email);
        const reply = await SELF.fetch("http://localhost:9501/v1/auth/neon/webhook", {
            method: "POST",
            headers: await signStandInWebhook(raw, Date.now()),
            body: raw,
        });
        expect(reply.status).toBe(204);
        const mail = await mailTo(email);
        expect(mail.text).toContain("482913");
        expect(mail.text).toContain("expires in 15 minutes");
    });

    it("refuses an unsigned, altered or stale delivery", async () => {
        const raw = body(freshEmail("forged"));
        const send = (headers: Record<string, string>, text = raw) =>
            SELF.fetch("http://localhost:9501/v1/auth/neon/webhook", {
                method: "POST",
                headers,
                body: text,
            });
        expect((await send({ "content-type": "application/json" })).status).toBe(401);
        const signed = await signStandInWebhook(raw, Date.now());
        expect((await send(signed, raw.replace("482913", "111111"))).status).toBe(401);
        const stale = await signStandInWebhook(raw, Date.now() - 6 * 60_000);
        expect((await send(stale)).status).toBe(401);
    });

    it("acknowledges events it doesn't handle", async () => {
        const raw = JSON.stringify({ event_type: "user.created", event_id: "e1", user: {} });
        const reply = await SELF.fetch("http://localhost:9501/v1/auth/neon/webhook", {
            method: "POST",
            headers: await signStandInWebhook(raw, Date.now()),
            body: raw,
        });
        expect(reply.status).toBe(204);
    });
});

describe("Google and Apple by redirect", () => {
    it("hands a Google sign-in to the app once, within its minute", async () => {
        const email = freshEmail("google");
        const landing = await redirectSignIn("google", email);
        expect(landing).toMatch(/^rally:\/\/auth\?handoff=/);
        const code = new URL(landing).searchParams.get("handoff") ?? "";
        const first = await call("POST", "/v1/auth/handoff", { body: { code } });
        expect(first.status).toBe(200);
        const session = (await first.json()) as Session;
        expect(decodeJwt(session.jwt).email).toBe(email);
        const again = await call("POST", "/v1/auth/handoff", { body: { code } });
        expect(((await again.json()) as { error: { code: string } }).error.code).toBe(
            "handoff_expired",
        );
    });

    it("sends the web player its handoff on the Worker's own /play", async () => {
        const landing = await redirectSignIn("apple", freshEmail("apple-web"), "web");
        expect(landing).toMatch(/^http:\/\/localhost:9501\/play\/auth\?handoff=/);
    });

    it("signs the same address in as the same account by email and by Google", async () => {
        const email = freshEmail("both");
        const byEmail = await emailSignIn(email);
        const landing = await redirectSignIn("google", email);
        const code = new URL(landing).searchParams.get("handoff") ?? "";
        const byGoogle = (await (
            await call("POST", "/v1/auth/handoff", { body: { code } })
        ).json()) as Session;
        expect(byGoogle.playerId).toBe(byEmail.playerId);
    });

    it("refuses a callback whose state doesn't match the browser's", async () => {
        const start = await call("GET", "/v1/auth/google/start");
        const landed = await call("GET", "/v1/auth/google/callback?state=forged&to=app", {
            headers: { cookie: cookiesFrom(start) },
        });
        expect(landed.headers.get("location")).toBe("rally://auth?error=failed");
    });

    it("reports a cancel on the provider's page", async () => {
        const start = await call("GET", "/v1/auth/google/start?to=app");
        const state = new URL(start.headers.get("location") ?? "").searchParams.get("state");
        const neon = await SELF.fetch(
            `http://localhost:9501/fake/neon/callback/google?state=${state}&error=access_denied`,
            { redirect: "manual" },
        );
        const ours = neon.headers.get("location") ?? "";
        const landed = await SELF.fetch(ours, {
            redirect: "manual",
            headers: { cookie: cookiesFrom(start) },
        });
        expect(landed.headers.get("location")).toBe("rally://auth?error=cancelled");
    });
});

describe("native Apple sign-in", () => {
    it("signs in with the idToken and keeps Apple's refresh token for revocation", async () => {
        const email = freshEmail("native");
        const issued = (await (
            await fetch(`${FAKES}/apple/test/token`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ email }),
            })
        ).json()) as { id_token: string; code: string };
        const reply = await call("POST", "/v1/auth/apple/native", {
            body: { idToken: issued.id_token, authorizationCode: issued.code },
        });
        expect(reply.status).toBe(200);
        const session = (await reply.json()) as Session;
        const grants = await env.PLAYER.getByName(session.playerId).appleGrants();
        expect(grants).toHaveLength(1);
        expect(grants[0]?.clientId).toBe("app.rally.duels");
    });

    it("refuses a token Apple didn't sign", async () => {
        const forged = `${btoa(JSON.stringify({ alg: "RS256" }))}.${btoa(
            JSON.stringify({ iss: "https://appleid.apple.com", email: "x@y.z" }),
        )}.c2ln`;
        const reply = await call("POST", "/v1/auth/apple/native", { body: { idToken: forged } });
        expect(reply.status).toBe(401);
    });

    it("is off unless APPLE_SIGN_IN is native", async () => {
        const reply = await worker.fetch(
            new Request("http://localhost:9501/v1/auth/apple/native", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ idToken: "x".repeat(40) }),
            }),
            { ...env, APPLE_SIGN_IN: "redirect" },
            createExecutionContext(),
        );
        expect(reply.status).toBe(404);
    });
});

describe("stand-ins when deployed", () => {
    it("refuses every request in production with the stand-ins on", async () => {
        for (const path of ["/v1/health", "/fake/neon/.well-known/jwks.json"]) {
            const reply = await worker.fetch(
                new Request(`http://localhost:9501${path}`),
                { ...env, RALLY_ENV: "production" },
                createExecutionContext(),
            );
            expect(reply.status).toBe(500);
        }
    });
});
