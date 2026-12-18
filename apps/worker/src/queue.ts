import { DurableObject } from "cloudflare:workers";

import type { Env } from "./env.ts";

/** The `Queue` object, one per mode and rated setting: tickets, widening windows and ghost offers. */
export class Queue extends DurableObject<Env> {}
