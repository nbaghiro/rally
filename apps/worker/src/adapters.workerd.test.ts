import { afterEach, describe, expect, it, vi } from "vitest";

import { RevenueCatWebhook } from "@rally/contract/purchases";

import { env, makePlayer, withPushToken } from "./client.workerd.ts";
import { database } from "./database.ts";
import { sendEmail, signInEmail } from "./email.ts";
import type { Env } from "./env.ts";
import { verifyPlayIntegrity } from "./integrity.ts";
import { NeonAuth } from "./neon.ts";
import { friendRequestPush, sendPush } from "./push.ts";

// The real adapters, with the stand-ins off, build the requests each vendor documents. Every
// outbound fetch is caught here and answered, so nothing leaves the machine and no key is real.

type Sent = { url: string; method: string; headers: Headers; body: string };

function capture(answer: (sent: Sent) => Response): Sent[] {
    const sent: Sent[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        const request = new Request(input, init);
        const entry = {
            url: request.url,
            method: request.method,
            headers: request.headers,
            body: await request.text(),
        };
        sent.push(entry);
        return answer(entry);
    });
    return sent;
}

function live(vars: Partial<Env>): Env {
    return { ...env, RALLY_STAND_INS: "0", RALLY_ENV: "test", ...vars };
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe("Resend", () => {
    it("posts the email with the key, the sender and the idempotency key", async () => {
        const sent = capture(() => Response.json({ id: "email-1" }));
        const email = signInEmail({
            to: "racer@example.com",
            code: "123456",
            siteUrl: "https://rally.app",
            minutes: 10,
            eventId: "evt-1",
        });
        await sendEmail(
            live({ RESEND_API_KEY: "re_test_key", EMAIL_FROM: "Rally <signin@rally.app>" }),
            email,
        );
        expect(sent).toHaveLength(1);
        const [request] = sent as [Sent];
        expect(request.url).toBe("https://api.resend.com/emails");
        expect(request.method).toBe("POST");
        expect(request.headers.get("authorization")).toBe("Bearer re_test_key");
        expect(request.headers.get("idempotency-key")).toBe("send-otp/evt-1");
        expect(JSON.parse(request.body)).toEqual({
            from: "Rally <signin@rally.app>",
            to: ["racer@example.com"],
            subject: "123456 is your Rally sign-in code",
            text: email.text,
            html: email.html,
        });
    });

    it("refuses to send without a key rather than falling back", async () => {
        const sent = capture(() => Response.json({}));
        await expect(
            sendEmail(live({ RESEND_API_KEY: "" }), {
                to: "a@example.com",
                subject: "s",
                text: "t",
                html: "h",
            }),
        ).rejects.toThrow("RESEND_API_KEY");
        expect(sent).toEqual([]);
    });
});

describe("Expo push", () => {
    it("posts each device's message with the access token, link and ttl", async () => {
        const player = await makePlayer();
        const token = await withPushToken(player);
        const sent = capture(() => Response.json({ data: [{ status: "ok", id: "ticket-1" }] }));
        const outcome = await sendPush(
            live({ EXPO_ACCESS_TOKEN: "expo_test_token" }),
            database(env),
            { ...friendRequestPush(player.playerId, "otherracer"), ttl: 60 },
            Date.now(),
        );
        expect(outcome).toBe("sent");
        const [request] = sent as [Sent];
        expect(request.url).toBe("https://exp.host/--/api/v2/push/send");
        expect(request.headers.get("authorization")).toBe("Bearer expo_test_token");
        expect(request.headers.get("content-type")).toBe("application/json");
        expect(JSON.parse(request.body)).toEqual([
            {
                to: token,
                title: "New friend request",
                body: "otherracer wants to be friends on Rally.",
                data: expect.objectContaining({
                    url: "rally:///friend-requests",
                    category: "friend",
                }),
                sound: "default",
                priority: "high",
                ttl: 60,
            },
        ]);
    });
});

describe("Neon Auth", () => {
    it("asks for a sign-in code and signs in with it at the documented paths", async () => {
        const sent = capture((request) =>
            request.url.endsWith("/get-session?disableCookieCache=true")
                ? Response.json({
                      session: { token: "session-token", userId: "u1" },
                      user: { id: "u1", email: "racer@example.com", emailVerified: true },
                  })
                : Response.json({ token: "session-token" }),
        );
        const neon = new NeonAuth(
            live({ NEON_AUTH_BASE_URL: "https://ep-test.neonauth.example/neondb/auth" }),
        );
        await neon.sendCode("racer@example.com");
        await neon.signInWithCode("racer@example.com", "123456").catch(() => null);
        const [code, signIn, session] = sent as [Sent, Sent, Sent];
        expect(code.url).toBe(
            "https://ep-test.neonauth.example/neondb/auth/email-otp/send-verification-otp",
        );
        expect(JSON.parse(code.body)).toEqual({ email: "racer@example.com", type: "sign-in" });
        expect(code.headers.get("origin")).toBe(env.SITE_URL ?? "https://rally.app");
        expect(signIn.url).toBe("https://ep-test.neonauth.example/neondb/auth/sign-in/email-otp");
        expect(JSON.parse(signIn.body)).toEqual({ email: "racer@example.com", otp: "123456" });
        expect(session.method).toBe("GET");
        expect(session.headers.get("authorization")).toBe("Bearer session-token");
    });
});

async function serviceKey(): Promise<string> {
    const pair = (await crypto.subtle.generateKey(
        {
            name: "RSASSA-PKCS1-v1_5",
            modulusLength: 2048,
            publicExponent: new Uint8Array([1, 0, 1]),
            hash: "SHA-256",
        },
        true,
        ["sign", "verify"],
    )) as CryptoKeyPair;
    const der = new Uint8Array(
        (await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer,
    );
    const base64 = btoa(String.fromCharCode(...der));
    return `-----BEGIN PRIVATE KEY-----\n${base64.match(/.{1,64}/g)?.join("\n")}\n-----END PRIVATE KEY-----`;
}

describe("Play Integrity", () => {
    it("trades a signed service-account assertion for a token, then decodes the device's token", async () => {
        const sent = capture((request) =>
            request.url === "https://oauth2.googleapis.com/token"
                ? Response.json({ access_token: "google-access" })
                : Response.json({
                      tokenPayloadExternal: {
                          requestDetails: {
                              requestPackageName: "app.rally.test",
                              timestampMillis: String(Date.now()),
                          },
                          appIntegrity: { appRecognitionVerdict: "PLAY_RECOGNIZED" },
                          deviceIntegrity: { deviceRecognitionVerdict: ["MEETS_DEVICE_INTEGRITY"] },
                      },
                  }),
        );
        const verdict = await verifyPlayIntegrity(
            live({
                RALLY_APP_ID: "app.rally.test",
                PLAY_INTEGRITY_CLIENT_EMAIL: "integrity@rally-test.iam.gserviceaccount.com",
                PLAY_INTEGRITY_PRIVATE_KEY: await serviceKey(),
            }),
            "device-token",
        );
        expect(verdict).toBe("passed");
        const [oauth, decode] = sent as [Sent, Sent];
        const form = new URLSearchParams(oauth.body);
        expect(form.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer");
        const [header, claims] = (form.get("assertion") ?? "")
            .split(".")
            .slice(0, 2)
            .map((part) => JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/"))));
        expect(header).toMatchObject({ alg: "RS256" });
        expect(claims).toMatchObject({
            iss: "integrity@rally-test.iam.gserviceaccount.com",
            aud: "https://oauth2.googleapis.com/token",
            scope: "https://www.googleapis.com/auth/playintegrity",
        });
        expect(decode.url).toBe(
            "https://playintegrity.googleapis.com/v1/app.rally.test:decodeIntegrityToken",
        );
        expect(decode.headers.get("authorization")).toBe("Bearer google-access");
        expect(JSON.parse(decode.body)).toEqual({ integrity_token: "device-token" });
    });
});

describe("RevenueCat", () => {
    it("accepts the webhook body RevenueCat documents for every event type the Worker reads", () => {
        for (const type of ["INITIAL_PURCHASE", "RENEWAL", "CANCELLATION", "BILLING_ISSUE"]) {
            const body = {
                api_version: "1.0",
                event: {
                    id: crypto.randomUUID(),
                    type,
                    app_user_id: crypto.randomUUID(),
                    original_app_user_id: "$RCAnonymousID:abc",
                    product_id: "rally_pro_yearly",
                    period_type: "NORMAL",
                    store: "APP_STORE",
                    environment: "PRODUCTION",
                    event_timestamp_ms: Date.now(),
                    expiration_at_ms: Date.now() + 86_400_000,
                    grace_period_expiration_at_ms: null,
                    cancel_reason: null,
                    aliases: ["$RCAnonymousID:abc"],
                    price_in_purchased_currency: 29.99,
                },
            };
            expect(RevenueCatWebhook.safeParse(body).success).toBe(true);
        }
    });
});
