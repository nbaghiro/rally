import { DurableObject } from "cloudflare:workers";

import type { Env } from "./env.ts";

/** The `Room` object, one per room code: members, host settings and the matches it starts. */
export class Room extends DurableObject<Env> {}
