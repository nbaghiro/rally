// Development routes, refused unless the stand-ins are on: players with a token for the bots and
// the dev links, the dev clock and a trigger for each cron job.
import { Hono } from "hono";
import { z } from "zod";

import { Mode, Username } from "@rally/contract/primitives";
import { playerByUsername, signUp } from "@rally/db/players";
import { setRating } from "@rally/db/ratings";
import { audit, saveStaff } from "@rally/db/safety";
import { START } from "@rally/rules/glicko";

import { ApiError } from "./api.ts";
import { clockOffset, iso, now, setClockOffset } from "./clock.ts";
import { readConfig } from "./config.ts";
import { jobHooks } from "./cron.ts";
import { database } from "./database.ts";
import type { Env } from "./env.ts";
import { signStandIn } from "./fakes.ts";
import { JOBS, runJob, type Job } from "./jobs.ts";

const DEV_STAFF = "dev@rally.localhost";

const NewPlayer = z.object({
    username: Username.optional(),
    timezone: z.string().min(1).max(64).default("UTC"),
    country: z
        .string()
        .regex(/^[A-Z]{2}$/)
        .nullable()
        .default(null),
    ratings: z.partialRecord(Mode, z.number().min(100).max(3000)).default({}),
});

const SignIn = z.object({ username: Username });

const Clock = z.union([
    z.object({ offsetMs: z.number().int() }),
    z.object({ advanceMs: z.number().int() }),
    z.object({ at: z.iso.datetime({ offset: true }) }),
]);

async function body<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
    const parsed = schema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError("bad_request", parsed.error.message);
    return parsed.data;
}

async function token(env: Env, playerId: string, username: string | null) {
    const { jwt, exp } = await signStandIn(env, playerId, { email: `${username}@rally.test` });
    return { playerId, username, jwt, expiresAt: new Date(exp * 1000).toISOString() };
}

export const dev = new Hono<{ Bindings: Env }>();

dev.use("*", async (c, next) => {
    if (!readConfig(c.env).standIns) throw new ApiError("not_found", "No such route.");
    await next();
});

dev.post("/players", async (c) => {
    const input = await body(c.req.raw, NewPlayer);
    const db = database(c.env);
    const id = crypto.randomUUID();
    const username = input.username ?? `bot_${id.slice(0, 8)}`;
    const at = iso();
    const statements = [
        signUp({
            id,
            username,
            born: "2000-01-01",
            country: input.country,
            timezone: input.timezone,
            at,
        }),
        ...Object.entries(input.ratings).flatMap(([mode, rating]) =>
            setRating({
                staff: DEV_STAFF,
                action: "rating.reset",
                playerId: id,
                mode: mode as Mode,
                rating,
                deviation: 60,
                volatility: START.volatility,
                reason: "Development player",
                at,
            }),
        ),
    ];
    await db.transaction(statements);
    return c.json(await token(c.env, id, username), 201);
});

dev.post("/sign-in", async (c) => {
    const { username } = await body(c.req.raw, SignIn);
    const player = await playerByUsername(database(c.env), username);
    if (!player) throw new ApiError("not_found", "No player with that username.");
    return c.json(await token(c.env, player.id, player.username));
});

dev.get("/clock", (c) => c.json({ now: iso(), offsetMs: clockOffset() }));

dev.post("/clock", async (c) => {
    const input = await body(c.req.raw, Clock);
    if ("offsetMs" in input) setClockOffset(input.offsetMs);
    else if ("advanceMs" in input) setClockOffset(clockOffset() + input.advanceMs);
    else setClockOffset(Date.parse(input.at) - Date.now());
    return c.json({ now: iso(), offsetMs: clockOffset() });
});

dev.post("/jobs/:job", async (c) => {
    const job = c.req.param("job") as Job;
    if (!JOBS.includes(job)) throw new ApiError("not_found", `No job called ${job}.`);
    const db = database(c.env);
    const steps = await runJob(job, db, now(), jobHooks(c.env, db));
    return c.json({ job, steps });
});

const StaffInput = z.object({
    email: z.email(),
    role: z.enum(["support", "moderator", "reviewer", "admin"]),
});

const ConfigInput = z.union([
    z.object({
        key: z.literal("maintenance"),
        on: z.boolean(),
        until: z.iso.datetime({ offset: true }).nullable().default(null),
        message: z.string().max(200).nullable().default(null),
    }),
    z.object({ key: z.literal("min_protocol"), version: z.number().int().min(1) }),
]);

/**
 * Sets maintenance or the minimum protocol as the admin console does, without staff sign-in, so
 * the device flows can show the lobby's maintenance notice and the forced update. Unlike the
 * console, any protocol version is allowed, since forcing an update means asking for one above
 * the app's.
 */
dev.post("/config", async (c) => {
    const input = await body(c.req.raw, ConfigInput);
    const data =
        input.key === "maintenance"
            ? { on: input.on, until: input.until, message: input.message }
            : { version: input.version };
    await database(c.env).query(
        audit({
            staff: DEV_STAFF,
            action: `config.${input.key}`,
            target: "config",
            reason: "Development config",
            data,
            at: iso(),
        }),
    );
    return c.json(data);
});

/** Puts an address on the staff list, so the admin console can be tried with the stand-ins. */
dev.post("/staff", async (c) => {
    const input = await body(c.req.raw, StaffInput);
    const email = input.email.toLowerCase();
    await database(c.env).transaction([
        saveStaff(email, input.role),
        audit({
            staff: DEV_STAFF,
            action: "staff.save",
            target: email,
            reason: "Development staff",
            data: { role: input.role },
            at: iso(),
        }),
    ]);
    return c.json({ email, role: input.role }, 201);
});
