import { z } from "zod";

import { IsoTime } from "./protocol.ts";
import { PlayerId } from "./primitives.ts";

/** Bodies and replies for `/v1/auth/*`, the Neon Auth proxy and the guest token route. */

export const Email = z.email().max(254);

/** `POST /v1/auth/email/start`: Neon sends a six-digit code, and the email also links to it. */
export const EmailStart = z.object({ email: Email });
export type EmailStart = z.infer<typeof EmailStart>;

/**
 * Sent alongside a sign-in body when the device holds a guest JWT. Signing in to an account that
 * already has a profile moves the guest's rows into it in the same request; a new account takes
 * them at sign-up instead, after the age gate.
 */
export const GuestCarry = z.object({ guest: z.string().min(20).optional() });

/** `POST /v1/auth/email/verify`. */
export const EmailVerify = GuestCarry.extend({
    email: Email,
    code: z.string().regex(/^\d{6}$/),
});
export type EmailVerify = z.infer<typeof EmailVerify>;

/** Query for `GET /v1/auth/google/start` and `GET /v1/auth/apple/start`, the browser redirects. */
export const SocialStart = z.object({
    /** Where the callback sends the handoff: the app's scheme or the web player. */
    to: z.enum(["app", "web"]).default("app"),
});
export type SocialStart = z.infer<typeof SocialStart>;

/** `POST /v1/auth/apple/native`, used only when the Worker runs with native Apple sign-in. */
export const AppleNative = GuestCarry.extend({
    idToken: z.string().min(20).max(4096),
    nonce: z.string().max(128).optional(),
    /** Apple's one-time authorization code, exchanged for the refresh token kept for revocation. */
    authorizationCode: z.string().min(1).max(1024).optional(),
});
export type AppleNative = z.infer<typeof AppleNative>;

/** `POST /v1/auth/handoff`: the one-time code from `rally://auth?handoff=…`, valid 60 seconds. */
export const Handoff = GuestCarry.extend({ code: z.string().min(16).max(128) });
export type Handoff = z.infer<typeof Handoff>;

/** A JWT the API and sockets accept as a bearer. */
export const Token = z.object({
    jwt: z.string().min(20),
    expiresAt: IsoTime,
});
export type Token = z.infer<typeof Token>;

/**
 * A signed-in session: Neon's opaque session token for the secure store, and a short JWT kept in
 * memory. `merged` is true when a guest's rows moved into this account during sign-in.
 */
export const Session = Token.extend({
    session: z.string().min(16),
    playerId: PlayerId,
    /** True until the player has chosen a username and passed the age gate. */
    needsProfile: z.boolean(),
    merged: z.boolean(),
});
export type Session = z.infer<typeof Session>;

/** `POST /v1/auth/refresh`: the session token for a new JWT. */
export const Refresh = z.object({ session: z.string().min(16) });
export type Refresh = z.infer<typeof Refresh>;

/** `POST /v1/auth/guest`: a guest JWT signed by the Worker, 30 days, refreshable. */
export const GuestStart = z.object({
    /** The guest JWT the device already holds, to refresh it instead of making a new guest. */
    jwt: z.string().min(20).optional(),
});
export type GuestStart = z.infer<typeof GuestStart>;

export const GuestSession = Token.extend({ playerId: PlayerId });
export type GuestSession = z.infer<typeof GuestSession>;

/** `POST /v1/auth/sign-out`. */
export const SignOut = z.object({
    session: z.string().min(16),
    everywhere: z.boolean().default(false),
});
export type SignOut = z.infer<typeof SignOut>;

/**
 * `POST /v1/auth/neon/webhook` for the `send.otp` event, after the Ed25519 signature check on the
 * raw body. The shape follows Neon's webhook reference: an envelope with `event_id`,
 * `event_type`, `timestamp` and `user`, and the code in `event_data`. Unknown fields are kept so a
 * change on Neon's side reaches the logs instead of failing.
 */
export const NeonOtpWebhook = z.looseObject({
    event_id: z.string().min(1).max(128),
    event_type: z.literal("send.otp"),
    timestamp: z.string(),
    user: z.looseObject({ email: Email.optional() }),
    event_data: z.looseObject({
        otp_code: z.string().regex(/^\d{6}$/),
        otp_type: z.enum(["sign-in", "email-verification", "forget-password", "phone-number"]),
        delivery_preference: z.enum(["email", "sms"]).optional(),
        user_exists: z.boolean().optional(),
        expires_at: z.string().optional(),
    }),
});
export type NeonOtpWebhook = z.infer<typeof NeonOtpWebhook>;

/** Claims Rally relies on in a verified JWT, from Neon Auth or the guest issuer. */
export const GUEST_ISSUER = "rally-guest";

export const Claims = z.looseObject({
    sub: PlayerId,
    iss: z.string().min(1),
    exp: z.number().int(),
});
export type Claims = z.infer<typeof Claims>;
