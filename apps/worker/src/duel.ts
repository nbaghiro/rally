import { DurableObject } from "cloudflare:workers";

import type { Env } from "./env.ts";

/** The `Duel` object, one per match: seed, question stream, clock, answers, result and the outbox. */
export class Duel extends DurableObject<Env> {}
