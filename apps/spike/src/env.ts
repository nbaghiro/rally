import type { AlarmDuel, PlainDuel } from "./duel.ts";
import type { Probe } from "./probe.ts";

/** The spike Worker's bindings and vars from wrangler.jsonc, and its optional secret. */
export type Env = {
    /** local or staging. The Neon Auth stand-in and the HTTP driver's stand-in run only locally. */
    SPIKE_ENV?: string;
    /** Neon's pooled connection string, for the HTTP driver on staging. A secret. */
    NEON_HTTP_URL?: string;
    PLAIN_DUEL: DurableObjectNamespace<PlainDuel>;
    ALARM_DUEL: DurableObjectNamespace<AlarmDuel>;
    PROBE: DurableObjectNamespace<Probe>;
    HYPERDRIVE: Hyperdrive;
};
