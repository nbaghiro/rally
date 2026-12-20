import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { expect, type Page } from "@playwright/test";

import type { StaffRole } from "@rally/contract/admin";
import { pgDriver, type Driver } from "@rally/db/driver";
import { addPlayer, addRatedGames } from "@rally/db/fixtures";
import { saveStaff } from "@rally/db/safety";

// What the admin suites share: the test stack's database, where each test seeds the players,
// matches, holds and reports it works on, staff for every role, and signing in to the console
// through the Access stand-in the way a person does.

const ROOT = resolve(import.meta.dirname, "../..");
const WORKER = process.env.E2E_WORKER_URL ?? "http://127.0.0.1:19501";

/** The stack's database: `pnpm stack` writes where it made it. */
export function stackDatabase(): Driver {
    const url =
        process.env.E2E_DATABASE_URL ??
        readFileSync(join(ROOT, ".tmp/stack/database-url"), "utf8").trim();
    return pgDriver(url);
}

/** A short tag that keeps one run's usernames and emails apart from another's. */
export function runTag(): string {
    return `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

export type Staff = Record<StaffRole, string>;

/** One staff address per role for this run. */
export async function seedStaff(db: Driver, tag: string): Promise<Staff> {
    const staff: Staff = {
        support: `support.${tag}@rally.test`,
        moderator: `moderator.${tag}@rally.test`,
        reviewer: `reviewer.${tag}@rally.test`,
        admin: `admin.${tag}@rally.test`,
    };
    for (const [role, email] of Object.entries(staff)) {
        await db.query(saveStaff(email, role as StaffRole));
    }
    return staff;
}

/** A signed-up player with 12 rated Sprint wins over the last day, enough for the boards. */
export async function seedPlayer(
    db: Driver,
    username: string,
): Promise<{ id: string; matches: string[] }> {
    const id = await addPlayer(db, username);
    const matches = await addRatedGames(db, id, {
        count: 12,
        rating: 1400,
        until: Date.now() - 3_600_000,
        times: [1400, 1650, 1200, 1900, 1500],
    });
    return { id, matches };
}

/** Signs in through the Access stand-in's form and waits for the console to open. */
export async function signIn(page: Page, email: string): Promise<void> {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Sign in to Rally admin" })).toBeVisible({
        timeout: 20_000,
    });
    await page.getByLabel("Staff email").fill(email);
    await page.getByRole("button", { name: "Sign in" }).click();
}

export async function signedIn(page: Page, email: string): Promise<void> {
    await signIn(page, email);
    await expect(page.locator(".who")).toContainText(email, { timeout: 20_000 });
}

/** The newest audit rows for a target. */
export async function auditsFor(
    db: Driver,
    target: string,
): Promise<{ action: string; reason: string; staff: string }[]> {
    const { rows } = await db.query({
        text: `select action, reason, staff from audits where target = $1 order by at desc`,
        values: [target],
    });
    return rows as { action: string; reason: string; staff: string }[];
}

/** A player's token from the stand-in, to read the API as they would. */
export async function playerToken(username: string): Promise<string> {
    const reply = await fetch(`${WORKER}/v1/dev/sign-in`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username }),
    });
    if (!reply.ok) throw new Error(`Couldn't sign in as ${username}: ${reply.status}`);
    return ((await reply.json()) as { jwt: string }).jwt;
}

export async function asPlayer<T>(jwt: string, path: string): Promise<T> {
    const reply = await fetch(`${WORKER}${path}`, { headers: { authorization: `Bearer ${jwt}` } });
    if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
    return (await reply.json()) as T;
}

/** Calls an admin route from inside the console page, with the console's own Access token. */
export async function adminCall(
    page: Page,
    method: string,
    path: string,
    body?: unknown,
): Promise<{ status: number; code: string | null }> {
    return page.evaluate(
        async ({ method, path, body }) => {
            const token = sessionStorage.getItem("rally.admin.access") ?? "";
            const reply = await fetch(path, {
                method,
                headers: {
                    "content-type": "application/json",
                    "cf-access-jwt-assertion": token,
                },
                ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            });
            const json = (await reply.json().catch(() => null)) as {
                error?: { code?: string };
            } | null;
            return { status: reply.status, code: json?.error?.code ?? null };
        },
        { method, path, body },
    );
}
