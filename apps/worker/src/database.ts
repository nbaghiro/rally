import { httpDriver, pgDriver, type Driver } from "@rally/db/driver";

import { readConfig } from "./config.ts";
import type { Env } from "./env.ts";

/** Postgres for the Worker and its objects: Hyperdrive with `pg`, or Neon over HTTP. */
export function database(env: Env): Driver {
    const config = readConfig(env);
    if (config.databaseDriver === "http") return httpDriver(env.NEON_HTTP_URL ?? "");
    return pgDriver(env.HYPERDRIVE.connectionString);
}
