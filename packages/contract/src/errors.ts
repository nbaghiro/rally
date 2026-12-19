import { z } from "zod";

/**
 * Every error the API and the sockets can report. Clients choose their copy from the code, so
 * the server's `message` is for logs and admin, never shown to a player as it is.
 */
export const ERROR_CODES = {
    // Any route
    bad_request: 400,
    unauthorized: 401,
    account_required: 403,
    forbidden: 403,
    pro_required: 403,
    not_found: 404,
    conflict: 409,
    too_large: 413,
    update_required: 426,
    rate_limited: 429,
    server_error: 500,
    maintenance: 503,
    // Sign-in
    code_invalid: 400,
    code_expired: 400,
    too_many_attempts: 429,
    handoff_expired: 400,
    session_expired: 401,
    identity_in_use: 409,
    age_blocked: 403,
    // Account
    username_invalid: 400,
    username_reserved: 400,
    username_taken: 409,
    username_change_too_soon: 409,
    country_change_too_soon: 409,
    account_deleted: 410,
    // Friends, blocks and reports
    friend_limit: 409,
    already_friends: 409,
    request_not_found: 404,
    blocked: 403,
    report_limit: 429,
    // Daily
    daily_not_servable: 404,
    daily_already_played: 409,
    daily_not_open: 409,
    // Rooms
    room_not_found: 404,
    room_full: 409,
    room_closed: 410,
    room_playing: 409,
    not_host: 403,
    // Live play
    in_duel: 409,
    queue_cooldown: 429,
    challenges_off: 403,
    challenge_pending: 409,
    challenge_expired: 410,
    rated_limit: 409,
    protocol_violation: 400,
    match_over: 410,
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

export const ErrorCode = z.enum(Object.keys(ERROR_CODES) as [ErrorCode, ...ErrorCode[]]);

/** The HTTP status for an error code. */
export function errorStatus(code: ErrorCode): number {
    return ERROR_CODES[code];
}

/** The body of every non-2xx JSON reply. `retryAt` comes with cooldowns and rate limits. */
export const ErrorBody = z.object({
    error: z.object({
        code: ErrorCode,
        message: z.string().max(500).optional(),
        retryAt: z.iso.datetime({ offset: true }).optional(),
        /** Which input field was wrong, for `bad_request` and the username codes. */
        field: z.string().max(64).optional(),
        /** Usernames to offer when `username_taken`. */
        suggestions: z.array(z.string()).max(5).optional(),
    }),
});

export type ErrorBody = z.infer<typeof ErrorBody>;

/** The same error on a socket. The socket stays open unless the server closes it after. */
export const ErrorMessage = z.object({
    type: z.literal("error"),
    code: ErrorCode,
    message: z.string().max(500).optional(),
    /** The client message id this answers, when the error is about one message. */
    ref: z.number().int().nonnegative().optional(),
});

export type ErrorMessage = z.infer<typeof ErrorMessage>;

/** WebSocket close codes the server uses, in the 4000 to 4999 range for applications. */
export const CLOSE_CODES = {
    /** The JWT was missing, invalid or expired; reconnect after a refresh. */
    unauthorized: 4001,
    /** The client's protocol is below the server's minimum. */
    update_required: 4002,
    /** Repeated protocol violations. */
    protocol_violation: 4003,
    /** The match, room or session this socket belonged to has ended. */
    ended: 4004,
    /** The same player opened a newer socket to the same object. */
    replaced: 4005,
    /** The room was closed or the player was removed from it. */
    room_closed: 4006,
    /** The room turned this player away; a `refused` message said why just before. */
    refused: 4007,
} as const;
