import type { Context } from "hono";

import { errorStatus, type ErrorBody, type ErrorCode } from "@rally/contract/errors";
import { ROUTES, type RouteKey } from "@rally/contract/routes";

import { tokenFrom, verifyToken, type Identity } from "./auth.ts";
import type { Env } from "./env.ts";

/** The Hono app type every route file shares. */
export type App = { Bindings: Env };

/**
 * An error a route or object reports to the client. The code picks the client's copy; the
 * message is for logs and admin only.
 */
export class ApiError extends Error {
    readonly code: ErrorCode;
    readonly extra: { retryAt?: string; field?: string; suggestions?: string[] };

    constructor(
        code: ErrorCode,
        message?: string,
        extra: { retryAt?: string; field?: string; suggestions?: string[] } = {},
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

/** The caller's identity, checked against what the route allows. */
export async function identify(c: Context<App>, key: RouteKey): Promise<Identity> {
    const auth = ROUTES[key].auth;
    if (auth === "none" || auth === "webhook") throw new Error(`${key} has no caller to identify.`);
    const token = tokenFrom(c.req.raw);
    const identity = token ? await verifyToken(c.env, token) : null;
    if (!identity) throw new ApiError("unauthorized");
    if (auth === "account" && identity.guest) throw new ApiError("account_required");
    return identity;
}

/** The request body, checked against the route's schema. */
export async function parsed<T>(c: Context<App>, key: RouteKey): Promise<T> {
    const schema = (ROUTES[key] as { body?: { safeParse(v: unknown): unknown } }).body;
    const json: unknown = await c.req.json().catch(() => ({}));
    if (!schema) return json as T;
    const result = schema.safeParse(json) as {
        success: boolean;
        data?: T;
        error?: { message: string; issues?: { path: PropertyKey[] }[] };
    };
    if (!result.success) {
        const field = result.error?.issues?.[0]?.path.map(String).join(".");
        throw new ApiError("bad_request", result.error?.message, field ? { field } : {});
    }
    return result.data as T;
}

/** The query string, checked against the route's schema. */
export function queried<T>(c: Context<App>, key: RouteKey): T {
    const schema = (ROUTES[key] as { query?: { safeParse(v: unknown): unknown } }).query;
    const query = c.req.query();
    if (!schema) return query as T;
    const result = schema.safeParse(query) as { success: boolean; data?: T; error?: Error };
    if (!result.success) throw new ApiError("bad_request", result.error?.message);
    return result.data as T;
}
