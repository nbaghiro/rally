import { Hono } from "hono";

/**
 * The newest sign-in code Mailpit holds for an address, for the Maestro flows and the Playwright
 * suite. `GET /mail/code?email=` answers `{ code }`, or 204 while nothing has arrived. Reading the
 * code from the email itself keeps the webhook and the email in the path under test.
 */

const SUBJECT = /^(\d{6}) is your .+ sign-in code$/;

type Search = { messages?: { Subject?: string; Created?: string }[] };

export function codeFromSubject(subject: string | undefined): string | null {
    return SUBJECT.exec(subject ?? "")?.[1] ?? null;
}

export function mailFake(mailpitUrl: string): Hono {
    const app = new Hono();
    const base = mailpitUrl.replace(/\/$/, "");
    app.get("/mail/code", async (c) => {
        const email = c.req.query("email")?.trim().toLowerCase();
        if (!email) return c.json({ error: "email is required" }, 400);
        const query = encodeURIComponent(`to:"${email}" subject:"sign-in code"`);
        const reply = await fetch(`${base}/api/v1/search?limit=1&query=${query}`);
        if (!reply.ok) return c.json({ error: `Mailpit answered ${reply.status}` }, 502);
        const found = (await reply.json()) as Search;
        const code = codeFromSubject(found.messages?.[0]?.Subject);
        return code ? c.json({ code }) : c.body(null, 204);
    });
    return app;
}
