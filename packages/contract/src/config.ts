import { z } from "zod";

import { IsoTime } from "./protocol.ts";

/** A feature flag's name, such as `share_cards`. */
export const FlagName = z.string().regex(/^[a-z][a-z0-9_]{1,40}$/);

/**
 * `GET /v1/config`: what the lobby needs from the server before it lets a player start. Cached for
 * a minute, so turning on maintenance reaches every client within that time.
 */
export const ServerConfig = z.object({
    /** Clients below this protocol version show the forced update screen. */
    minProtocol: z.number().int().positive(),
    maintenance: z
        .object({ until: IsoTime.nullable(), message: z.string().max(280).nullable() })
        .nullable(),
    /** Feature flags the admin's Config page turns on and off, by name. */
    flags: z.record(FlagName, z.boolean()),
    /** The first daily's date; daily N is N - 1 days later. */
    launchDay: z.iso.date(),
    now: IsoTime,
});
export type ServerConfig = z.infer<typeof ServerConfig>;
