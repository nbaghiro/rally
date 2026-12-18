import { DurableObject } from "cloudflare:workers";

import type { Env } from "./env.ts";

/** The `Player` object, one per player: presence, friend fan-out, challenges and the active match. */
export class Player extends DurableObject<Env> {}
