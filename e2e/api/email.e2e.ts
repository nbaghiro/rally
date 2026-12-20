import { expect, test } from "@playwright/test";

import { call, MAILPIT, mailTo, newAccount, sprintWin, tidy } from "./rally.ts";

// Account emails (product.md 4.2 and 5.1), sent by the Worker through the stand-in to Mailpit:
// the welcome after sign-up, the data export with its JSON file, and the deletion notice.

test.afterEach(tidy);

type Part = { PartID: string; FileName: string; ContentType: string };

/** The attachments Mailpit holds on the newest email to an address with this subject. */
async function attachments(email: string, subject: RegExp): Promise<Part[]> {
    const search = await fetch(
        `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`,
    );
    const found = (await search.json()) as { messages?: { ID: string; Subject: string }[] };
    const hit = found.messages?.find((m) => subject.test(m.Subject));
    if (!hit) return [];
    const message = (await (await fetch(`${MAILPIT}/api/v1/message/${hit.ID}`)).json()) as {
        ID: string;
        Attachments?: Part[];
    };
    return (message.Attachments ?? []).map((part) => ({
        ...part,
        PartID: `${hit.ID}/${part.PartID}`,
    }));
}

test("account emails arrive through Mailpit @s4.2 @s5.1", async () => {
    const player = await newAccount("mail");
    const welcome = await mailTo(player.email, (m) => m.subject === "Your Rally account is ready");
    expect(welcome.text).toContain(`Welcome, ${player.username}`);

    // The export: the reply says when it was asked for, and the file follows by email.
    const rival = await newAccount("mailrival");
    await sprintWin(player, rival);
    const reply = await call("POST", "/v1/me/export", { jwt: player.jwt, body: {} });
    expect(reply.status).toBe(200);
    const { requestedAt } = (await reply.json()) as { requestedAt: string };
    expect(Number.isNaN(Date.parse(requestedAt))).toBe(false);
    const exported = await mailTo(player.email, (m) => m.subject === "Your Rally data");
    expect(exported.text).toContain(player.username);
    const [file] = await attachments(player.email, /^Your Rally data$/);
    expect(file).toMatchObject({ ContentType: "application/json" });
    expect(file?.FileName).toMatch(/^rally-data-\d{4}-\d\d-\d\d\.json$/);
    const [id, part] = (file?.PartID ?? "").split("/");
    const data = (await (await fetch(`${MAILPIT}/api/v1/message/${id}/part/${part}`)).json()) as {
        player: { id: string; username: string };
        matches: { your_answers: unknown[] | null }[];
    };
    expect(data.player).toMatchObject({ id: player.playerId, username: player.username });
    expect(data.matches).toHaveLength(1);

    // Deleting the account sends the date it goes and how to stop it.
    await call("DELETE", "/v1/me", {
        jwt: player.jwt,
        body: { confirm: true, session: player.session },
    });
    const deletion = await mailTo(player.email, (m) =>
        m.subject.startsWith("Your Rally account will be deleted on"),
    );
    expect(deletion.text).toContain("sign in again before then");
});
