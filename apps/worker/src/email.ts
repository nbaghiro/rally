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
    attachments?: Attachment[];
};

/** A file sent with an email, its content in base64. */
export type Attachment = { filename: string; content: string; contentType: string };

/** Base64 of a string's UTF-8 bytes, for an attachment. */
export function base64(text: string): string {
    const bytes = new TextEncoder().encode(text);
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
}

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
                ...(email.attachments
                    ? {
                          Attachments: email.attachments.map((file) => ({
                              Content: file.content,
                              Filename: file.filename,
                              ContentType: file.contentType,
                          })),
                      }
                    : {}),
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
            ...(email.attachments
                ? {
                      attachments: email.attachments.map((file) => ({
                          filename: file.filename,
                          content: file.content,
                          content_type: file.contentType,
                      })),
                  }
                : {}),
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
<tr><td style="padding-top:16px;font-size:14px;line-height:1.5;color:#6B6B6B">If you didn't ask to sign in, you can ignore this email. Nobody can sign in without the code.</td></tr>
<tr><td style="padding-top:24px;font-size:12px;color:#6B6B6B">${escape(PRODUCT.publisher)}</td></tr>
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

/**
 * The account emails (product.md 4.2) in one plain layout: a heading, a few short paragraphs and
 * at most one link. Sign-in codes have their own layout above.
 */
export function noticeEmail(input: {
    to: string;
    subject: string;
    heading: string;
    paragraphs: string[];
    link?: { label: string; url: string };
    idempotencyKey?: string;
}): Email {
    const text = [
        input.heading,
        "",
        ...input.paragraphs.flatMap((p) => [p, ""]),
        ...(input.link ? [`${input.link.label}: ${input.link.url}`, ""] : []),
        PRODUCT.publisher,
    ].join("\n");
    const body = input.paragraphs
        .map(
            (p) =>
                `<tr><td style="padding-top:12px;font-size:16px;line-height:1.5">${escape(p)}</td></tr>`,
        )
        .join("\n");
    const link = input.link
        ? `<tr><td style="padding:24px 0 0"><a href="${escape(input.link.url)}" style="display:inline-block;background:#FF4A1A;color:#FFFFFF;text-decoration:none;font-weight:700;padding:14px 22px;border-radius:12px">${escape(input.link.label)}</a></td></tr>`
        : "";
    const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:32px 16px;background:#F2F2F2;font-family:Manrope,Helvetica,Arial,sans-serif;color:#111111">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#FFFFFF;border-radius:16px;padding:32px">
<tr><td style="font-weight:900;font-style:italic;font-size:22px;letter-spacing:0.02em">${escape(PRODUCT.name.toUpperCase())}</td></tr>
<tr><td style="padding-top:24px;font-size:20px;font-weight:800;line-height:1.3">${escape(input.heading)}</td></tr>
${body}
${link}
<tr><td style="padding-top:24px;font-size:12px;color:#6B6B6B">${escape(PRODUCT.publisher)}</td></tr>
</table></td></tr></table>
</body>
</html>`;
    return {
        to: input.to,
        subject: input.subject,
        text,
        html,
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    };
}

/** After sign-up: the account exists, and what it is for. */
export function welcomeEmail(input: { to: string; username: string; playerId: string }): Email {
    return noticeEmail({
        to: input.to,
        subject: `Your ${PRODUCT.name} account is ready`,
        heading: `Welcome, ${input.username}`,
        paragraphs: [
            `Your ${PRODUCT.name} account is ready. Your ratings, streak and friends are kept with it, so you can sign in on another phone or the web and carry on.`,
            "You can change your username, notifications and privacy in Settings at any time.",
        ],
        idempotencyKey: `welcome/${input.playerId}`,
    });
}

/** After a deletion request: when it happens, and how to stop it. */
export function deletionEmail(input: { to: string; deletesAt: string; playerId: string }): Email {
    const date = new Date(input.deletesAt).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
    });
    return noticeEmail({
        to: input.to,
        subject: `Your ${PRODUCT.name} account will be deleted on ${date}`,
        heading: "We've received your request to delete your account",
        paragraphs: [
            `Your account is deactivated now and will be deleted on ${date}, with your ratings, match history, streak and friends.`,
            "If you change your mind, sign in again before then and the deletion is cancelled.",
            "If you didn't ask for this, sign in now to keep your account, then change how you sign in.",
        ],
        idempotencyKey: `deletion/${input.playerId}/${input.deletesAt}`,
    });
}

/** The data export a player asked for in Settings, as a JSON file. */
export function exportEmail(input: {
    to: string;
    username: string;
    json: string;
    requestedAt: string;
    playerId: string;
}): Email {
    return {
        ...noticeEmail({
            to: input.to,
            subject: `Your ${PRODUCT.name} data`,
            heading: "Here's the data you asked for",
            paragraphs: [
                `The attached file holds everything ${PRODUCT.name} keeps about ${input.username}: your account, ratings, duels with your own answers, dailies, drills, streak, leagues, friends, blocks, purchases, notifications and fair-play decisions.`,
                "It's a JSON file, which any text editor can open.",
                "If you didn't ask for this, sign in and change how you sign in.",
            ],
            idempotencyKey: `export/${input.playerId}/${input.requestedAt}`,
        }),
        attachments: [
            {
                filename: `${PRODUCT.name.toLowerCase()}-data-${input.requestedAt.slice(0, 10)}.json`,
                content: base64(input.json),
                contentType: "application/json",
            },
        ],
    };
}

export type FairPlayDecision = "warning" | "reset" | "suspended" | "banned" | "appeal";

/**
 * A fair-play decision after a person reviewed the account (product.md 5.4), or the receipt for
 * an appeal. Holds themselves are never emailed.
 */
export function fairPlayEmail(input: {
    to: string;
    decision: FairPlayDecision;
    /** The mode whose rating was reset, or the date a suspension ends. */
    detail?: string;
    siteUrl: string;
    caseId: string;
}): Email {
    const rules = new URL("/fair-play", input.siteUrl).toString();
    const appeal =
        "You can appeal within 30 days by replying to this email. A different reviewer will look at it.";
    const bodies: Record<
        FairPlayDecision,
        { subject: string; heading: string; paragraphs: string[] }
    > = {
        warning: {
            subject: `A fair-play warning on your ${PRODUCT.name} account`,
            heading: "A warning about fair play",
            paragraphs: [
                "We reviewed recent matches on your account and found play that doesn't fit our fair-play rules. This is a warning, and nothing else has changed.",
                "Duels must be played with mental arithmetic only, with no calculators, solvers or help from another person.",
                appeal,
            ],
        },
        reset: {
            subject: `Your ${PRODUCT.name} rating was reset`,
            heading: "Your rating was reset",
            paragraphs: [
                `We reviewed recent matches on your account and reset your ${input.detail ? `${input.detail} ` : ""}rating, because some results didn't come from fair play. Your opponents' rating changes from those matches were reversed.`,
                appeal,
            ],
        },
        suspended: {
            subject: `Your ${PRODUCT.name} account is suspended`,
            heading: "Your account is suspended",
            paragraphs: [
                `We reviewed recent matches on your account and found play that breaks our fair-play rules. You can't play rated duels${input.detail ? ` until ${input.detail}` : " for now"}.`,
                appeal,
            ],
        },
        banned: {
            subject: `Your ${PRODUCT.name} account is closed`,
            heading: "Your account is closed",
            paragraphs: [
                "We reviewed matches on your account and found repeated play that breaks our fair-play rules, so the account can no longer play.",
                appeal,
            ],
        },
        appeal: {
            subject: `We've received your ${PRODUCT.name} appeal`,
            heading: "We've received your appeal",
            paragraphs: [
                "A reviewer who wasn't part of the first decision will look at your matches again. We'll email you with the outcome.",
            ],
        },
    };
    const chosen = bodies[input.decision];
    return noticeEmail({
        to: input.to,
        subject: chosen.subject,
        heading: chosen.heading,
        paragraphs: chosen.paragraphs,
        link: { label: "Read the fair-play rules", url: rules },
        idempotencyKey: `fair-play/${input.caseId}/${input.decision}`,
    });
}

/** The outcome of an appeal, after a reviewer who wasn't part of the first decision looked. */
export function appealOutcomeEmail(input: {
    to: string;
    upheld: boolean;
    siteUrl: string;
    caseId: string;
}): Email {
    const rules = new URL("/fair-play", input.siteUrl).toString();
    return noticeEmail({
        to: input.to,
        subject: input.upheld
            ? `Your ${PRODUCT.name} appeal was accepted`
            : `Your ${PRODUCT.name} appeal was reviewed`,
        heading: input.upheld ? "Your appeal was accepted" : "We reviewed your appeal",
        paragraphs: input.upheld
            ? [
                  "A second reviewer looked at your matches again and reversed the decision.",
                  "Thanks for taking the time to write to us.",
              ]
            : [
                  "A second reviewer looked at your matches again and the decision stands.",
                  "This was the final review of this decision.",
              ],
        link: { label: "Read the fair-play rules", url: rules },
        idempotencyKey: `appeal/${input.caseId}/${input.upheld ? "upheld" : "dismissed"}`,
    });
}
