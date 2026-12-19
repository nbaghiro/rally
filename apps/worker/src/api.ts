import { errorStatus, type ErrorBody, type ErrorCode } from "@rally/contract/errors";

/**
 * An error a route or object reports to the client. The code picks the client's copy; the
 * message is for logs and admin only.
 */
export class ApiError extends Error {
    readonly code: ErrorCode;
    readonly extra: { retryAt?: string; field?: string };

    constructor(
        code: ErrorCode,
        message?: string,
        extra: { retryAt?: string; field?: string } = {},
    ) {
        super(message ?? code);
        this.code = code;
        this.extra = extra;
    }
}

export function errorResponse(code: ErrorCode, message?: string, extra: object = {}): Response {
    const body: ErrorBody = { error: { code, ...(message ? { message } : {}), ...extra } };
    return Response.json(body, { status: errorStatus(code) });
}

/** Headers the Worker sets on requests to its objects after it has verified the token. */
export const INTERNAL = {
    player: "x-rally-player",
    guest: "x-rally-guest",
    region: "x-rally-region",
    colo: "x-rally-colo",
} as const;
