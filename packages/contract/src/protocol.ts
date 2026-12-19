import { z } from "zod";

/**
 * The protocol every client speaks. HTTP routes live under `/v1`, and every WebSocket offers this
 * as its first subprotocol. A breaking change to any schema in this package gets a new protocol
 * name and a new set of schemas beside the old ones, so old clients keep working until the
 * server's minimum protocol moves past them.
 */
export const PROTOCOL = "rally.v1";

/** The protocol's number, compared with the server's minimum to decide on a forced update. */
export const PROTOCOL_VERSION = 1;

/** Browsers can't set headers on a WebSocket, so the JWT rides as a second subprotocol. */
export const BEARER_PREFIX = "bearer.";

/** The subprotocols a client offers when it opens a socket: `["rally.v1", "bearer.<jwt>"]`. */
export function socketProtocols(jwt: string): string[] {
    return [PROTOCOL, `${BEARER_PREFIX}${jwt}`];
}

/** The JWT from an offered subprotocol list, or null when there is none or the protocol differs. */
export function bearerFromProtocols(header: string | null): string | null {
    if (header === null) return null;
    const offered = header.split(",").map((part) => part.trim());
    if (!offered.includes(PROTOCOL)) return null;
    const bearer = offered.find((part) => part.startsWith(BEARER_PREFIX));
    const jwt = bearer?.slice(BEARER_PREFIX.length) ?? "";
    return jwt.length > 0 ? jwt : null;
}

/**
 * Live messages carry server-clock times as epoch milliseconds, because clients sync their clocks
 * to the server and schedule against these numbers. HTTP bodies carry ISO 8601 times instead.
 */
export const EpochMs = z.number().int().nonnegative();

export const IsoTime = z.iso.datetime({ offset: true });

/** Longest message either side may send on a socket, in characters of JSON. */
export const MAX_MESSAGE_LENGTH = 16_384;

/** Above this many messages a second from one client, a socket counts a protocol violation. */
export const MAX_MESSAGES_PER_SECOND = 20;

/** Every socket's clock sync and heartbeat: the client sends `ping` once a second. */
export const Ping = z.object({
    type: z.literal("ping"),
    id: z.number().int().nonnegative(),
    /** The client's clock when it sent the ping. */
    t: z.number(),
    /**
     * The client's latest round trip, measured from its own pongs. Only the client can time a
     * round trip on a socket, so the server takes this, capped, for the latency rule and the
     * fair-play clock check.
     */
    rtt: z.number().nonnegative().max(60_000).optional(),
});
export type Ping = z.infer<typeof Ping>;

export const Pong = z.object({
    type: z.literal("pong"),
    id: z.number().int().nonnegative(),
    t: z.number(),
    /** The server's clock when it answered. */
    at: EpochMs,
});
export type Pong = z.infer<typeof Pong>;

export type Parsed<T> = { ok: true; message: T } | { ok: false; reason: "too_large" | "malformed" };

/** Reads one socket frame against a message schema without throwing. */
export function parseMessage<T>(schema: z.ZodType<T>, frame: string | ArrayBuffer): Parsed<T> {
    if (typeof frame !== "string") return { ok: false, reason: "malformed" };
    if (frame.length > MAX_MESSAGE_LENGTH) return { ok: false, reason: "too_large" };
    let json: unknown;
    try {
        json = JSON.parse(frame);
    } catch {
        return { ok: false, reason: "malformed" };
    }
    const result = schema.safeParse(json);
    return result.success ? { ok: true, message: result.data } : { ok: false, reason: "malformed" };
}
