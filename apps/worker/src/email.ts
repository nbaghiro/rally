// Email from the Worker: Resend's API when deployed, Mailpit's send API locally with the stand-ins
// on. The sign-in email carries the six-digit code and a link to rally.app/auth that opens the app
// through Universal Links and App Links and fills the code in.
import { PRODUCT } from "@rally/brand/product";

import { readConfig } from "./config.ts";
import type { Env } from "./env.ts";

export type Email = {
    to: string;
    subject: string;
    text: string;
    html: string;
    /** Repeated sends with the same key are sent once, for webhook retries. */
    idempotencyKey?: string;
};

const RESEND_URL = "https://api.resend.com/emails";

export class EmailFailed extends Error {}

function sender(env: Env): { address: string; name: string } {
    const from = env.EMAIL_FROM?.trim() || `${PRODUCT.name} <signin@rally.localhost>`;
    const match = /^(.*)<([^>]+)>$/.exec(from);
    return match
        ? { name: (match[1] ?? "").trim(), address: (match[2] ?? "").trim() }
        : { name: PRODUCT.name, address: from };
}

export async function sendEmail(env: Env, email: Email): Promise<void> {
    const from = sender(env);
    if (readConfig(env).standIns) {
        const mailpit = (env.MAILPIT_URL?.trim() || "http://localhost:9506").replace(/\/$/, "");
        const response = await fetch(`${mailpit}/api/v1/send`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
                From: { Email: from.address, Name: from.name },
                To: [{ Email: email.to }],
                Subject: email.subject,
                Text: email.text,
                HTML: email.html,
            }),
        });
        if (!response.ok) throw new EmailFailed(`Mailpit answered ${response.status}.`);
        return;
    }
    const key = env.RESEND_API_KEY?.trim();
    if (!key) throw new EmailFailed("RESEND_API_KEY isn't set.");
    const response = await fetch(RESEND_URL, {
        method: "POST",
        headers: {
            "content-type": "application/json",
            authorization: `Bearer ${key}`,
            ...(email.idempotencyKey ? { "idempotency-key": email.idempotencyKey } : {}),
        },
        body: JSON.stringify({
            from: from.name ? `${from.name} <${from.address}>` : from.address,
            to: [email.to],
            subject: email.subject,
            text: email.text,
            html: email.html,
        }),
    });
    if (!response.ok) throw new EmailFailed(`Resend answered ${response.status}.`);
}

function escape(text: string): string {
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

/** Minutes until the code expires, from Neon's own expiry, rounded to a whole minute. */
export function minutesLeft(expiresAt: string | undefined, sentAt: number): number | null {
    if (!expiresAt) return null;
    const ms = Date.parse(expiresAt) - sentAt;
    return Number.isFinite(ms) && ms > 0 ? Math.max(1, Math.round(ms / 60_000)) : null;
}

/** The sign-in email: the code, the link that fills it in, and how long the code lasts. */
export function signInEmail(input: {
    to: string;
    code: string;
    siteUrl: string;
    minutes: number | null;
    eventId?: string;
}): Email {
    const link = new URL("/auth", input.siteUrl);
    link.searchParams.set("code", input.code);
    link.searchParams.set("email", input.to);
    const expiry =
        input.minutes === null
            ? "The code works once."
            : `The code works once and expires in ${input.minutes} ${input.minutes === 1 ? "minute" : "minutes"}.`;
    const text = [
        `Your ${PRODUCT.name} sign-in code is ${input.code}.`,
        "",
        `Enter it in the app, or open this link on your phone to sign in: ${link.toString()}`,
        "",
        expiry,
        "",
        "If you didn't ask to sign in, you can ignore this email. Nobody can sign in without the code.",
        "",
        PRODUCT.publisher,
    ].join("\n");
    const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:32px 16px;background:#F2F2F2;font-family:Manrope,Helvetica,Arial,sans-serif;color:#111111">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#FFFFFF;border-radius:16px;padding:32px">
<tr><td style="font-weight:900;font-style:italic;font-size:22px;letter-spacing:0.02em">${escape(PRODUCT.name.toUpperCase())}</td></tr>
<tr><td style="padding-top:24px;font-size:16px;line-height:1.5">Your sign-in code is</td></tr>
<tr><td style="padding:8px 0 16px;font-size:40px;font-weight:800;letter-spacing:0.18em;color:#FF4A1A">${escape(input.code)}</td></tr>
<tr><td style="font-size:16px;line-height:1.5">Enter it in the app, or open this link on your phone to sign in.</td></tr>
<tr><td style="padding:24px 0"><a href="${escape(link.toString())}" style="display:inline-block;background:#FF4A1A;color:#FFFFFF;text-decoration:none;font-weight:700;padding:14px 22px;border-radius:12px">Sign in to ${escape(PRODUCT.name)}</a></td></tr>
<tr><td style="font-size:14px;line-height:1.5;color:#3A3A3A">${escape(expiry)}</td></tr>
<tr><td style="padding-top:16px;font-size:14px;line-height:1.5;color:#7A7A7A">If you didn't ask to sign in, you can ignore this email. Nobody can sign in without the code.</td></tr>
<tr><td style="padding-top:24px;font-size:12px;color:#7A7A7A">${escape(PRODUCT.publisher)}</td></tr>
</table></td></tr></table>
</body>
</html>`;
    return {
        to: input.to,
        subject: `${input.code} is your ${PRODUCT.name} sign-in code`,
        text,
        html,
        ...(input.eventId ? { idempotencyKey: `send-otp/${input.eventId}` } : {}),
    };
}
