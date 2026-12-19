import { describe, expect, it } from "vitest";

import { EmailVerify, NeonOtpWebhook, Session, SignOut } from "./auth.ts";

describe("auth", () => {
    it("takes a six-digit code", () => {
        expect(EmailVerify.safeParse({ email: "a@b.co", code: "000000" }).success).toBe(true);
        expect(EmailVerify.safeParse({ email: "a@b.co", code: "00000" }).success).toBe(false);
        expect(EmailVerify.safeParse({ email: "not an email", code: "000000" }).success).toBe(
            false,
        );
    });

    it("describes a session reply", () => {
        const session = {
            jwt: "eyJhbGciOiJFZERTQSJ9.e30.sig",
            expiresAt: "2026-12-18T12:15:00.000Z",
            session: "opaque-session-token",
            playerId: "0193e1a0-0000-7000-8000-000000000001",
            needsProfile: true,
            merged: false,
        };
        expect(Session.parse(session)).toEqual(session);
    });

    it("signs out of one device unless asked otherwise", () => {
        expect(SignOut.parse({ session: "opaque-session-token" }).everywhere).toBe(false);
    });

    it("keeps unknown fields in the Neon webhook", () => {
        const body = {
            event_id: "550e8400-e29b-41d4-a716-446655440000",
            event_type: "send.otp",
            timestamp: "2026-12-18T12:00:00.000Z",
            context: { endpoint_id: "ep-example", project_name: "Rally" },
            user: { email: "a@b.co" },
            event_data: {
                otp_code: "123456",
                otp_type: "sign-in",
                delivery_preference: "email",
                user_exists: false,
                expires_at: "2026-12-18T12:05:00.000Z",
                extra: 1,
            },
        };
        expect(NeonOtpWebhook.parse(body)).toEqual(body);
        const sms = { ...body, event_data: { otp_code: "12345", otp_type: "sign-in" } };
        expect(NeonOtpWebhook.safeParse(sms).success).toBe(false);
    });
});
