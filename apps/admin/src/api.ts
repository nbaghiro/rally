import type { z } from "zod";

import { ACCESS_HEADER, ADMIN_ROUTES, type AdminRouteKey } from "@rally/contract/admin";
import { ErrorBody, type ErrorCode } from "@rally/contract/errors";

import { accessToken, forgetAccess } from "./access.ts";

type Routes = typeof ADMIN_ROUTES;

export type Reply<K extends AdminRouteKey> = Routes[K]["reply"] extends z.ZodType
    ? z.infer<Routes[K]["reply"]>
    : null;

export type Body<K extends AdminRouteKey> = Routes[K] extends { body: z.ZodType }
    ? z.input<Routes[K]["body"]>
    : never;

export type CallOptions<K extends AdminRouteKey> = {
    params?: Record<string, string>;
    query?: Record<string, string | number | undefined>;
    body?: Body<K>;
};

/** A failed call: the contract's error code, or `network` when the Worker couldn't be reached. */
export class ApiError extends Error {
    readonly code: ErrorCode | "network" | "bad_reply";
    readonly status: number;

    constructor(code: ErrorCode | "network" | "bad_reply", status: number, message: string) {
        super(message);
        this.code = code;
        this.status = status;
    }
}

/** `/v1/admin/players/:id` with `{ id }` becomes `/v1/admin/players/<id>`. */
export function pathFor(
    key: AdminRouteKey,
    params: Record<string, string> = {},
    query: Record<string, string | number | undefined> = {},
): { method: string; url: string } {
    const [method, pattern] = key.split(" ") as [string, string];
    const path = pattern.replace(/:([a-z]+)/g, (_, name: string) => {
        const value = params[name];
        if (value === undefined) throw new Error(`Missing ${name} for ${key}`);
        return encodeURIComponent(value);
    });
    const search = new URLSearchParams();
    for (const [name, value] of Object.entries(query)) {
        if (value !== undefined && value !== "") search.set(name, String(value));
    }
    const qs = search.toString();
    return { method, url: qs ? `${path}?${qs}` : path };
}

/**
 * Calls an admin route and checks the reply against the contract. Deployed, Cloudflare Access
 * adds its header on the way in; locally the stand-in token is sent instead.
 */
export async function call<K extends AdminRouteKey>(
    key: K,
    options: CallOptions<K> = {},
    fetcher: typeof fetch = fetch,
): Promise<Reply<K>> {
    const { method, url } = pathFor(key, options.params, options.query);
    const headers: Record<string, string> = { accept: "application/json" };
    const token = accessToken();
    if (token) headers[ACCESS_HEADER] = token;
    if (options.body !== undefined) headers["content-type"] = "application/json";
    let reply: Response;
    try {
        reply = await fetcher(url, {
            method,
            headers,
            credentials: "same-origin",
            body: options.body === undefined ? null : JSON.stringify(options.body),
        });
    } catch {
        throw new ApiError("network", 0, "The API could not be reached.");
    }
    const text = await reply.text();
    const data: unknown = text ? safeJson(text) : null;
    if (!reply.ok) {
        const error = ErrorBody.safeParse(data);
        const code = error.success ? error.data.error.code : statusCode(reply.status);
        if (reply.status === 401) forgetAccess();
        throw new ApiError(
            code,
            reply.status,
            error.success ? (error.data.error.message ?? "") : "",
        );
    }
    const schema = ADMIN_ROUTES[key].reply;
    if (schema === null) return null as Reply<K>;
    const parsed = (schema as z.ZodType).safeParse(data);
    if (!parsed.success) {
        throw new ApiError("bad_reply", reply.status, parsed.error.issues[0]?.message ?? "");
    }
    return parsed.data as Reply<K>;
}

function safeJson(text: string): unknown {
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}

function statusCode(status: number): ErrorCode {
    if (status === 401) return "unauthorized";
    if (status === 403) return "forbidden";
    if (status === 404) return "not_found";
    if (status === 409) return "conflict";
    if (status === 400) return "bad_request";
    return "server_error";
}
