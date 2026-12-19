import { Platform } from "react-native";
import type { z } from "zod";

import { ErrorBody, type ErrorCode } from "@rally/contract/errors";
import { ROUTES, type RouteKey } from "@rally/contract/routes";

/**
 * Calls to the Worker, typed by the contract's routes table. The web player is served by the
 * Worker under /play, so on the web it calls its own origin; the phones call
 * `EXPO_PUBLIC_API_URL`, which store builds must set (app.config.ts checks it).
 */

type Routes = typeof ROUTES;
type BodyOf<K extends RouteKey> = Routes[K] extends { body: z.ZodType }
    ? z.input<Routes[K]["body"]>
    : undefined;
type ReplyOf<K extends RouteKey> = Routes[K]["reply"] extends z.ZodType
    ? z.output<Routes[K]["reply"]>
    : null;

export function apiUrl(): string {
    if (Platform.OS === "web" && typeof window !== "undefined") return window.location.origin;
    return (process.env.EXPO_PUBLIC_API_URL?.trim() || "http://localhost:9501").replace(/\/$/, "");
}

/** A refusal from the API, with the contract's code, or `offline` when nothing answered. */
export class ApiError extends Error {
    readonly code: ErrorCode | "offline";
    readonly suggestions: string[];
    readonly field: string | null;

    constructor(
        code: ErrorCode | "offline",
        extra: { message?: string; suggestions?: string[]; field?: string } = {},
    ) {
        super(extra.message ?? code);
        this.name = "ApiError";
        this.code = code;
        this.suggestions = extra.suggestions ?? [];
        this.field = extra.field ?? null;
    }
}

export function errorCode(error: unknown): ErrorCode | "offline" | null {
    return error instanceof ApiError ? error.code : null;
}

export async function call<K extends RouteKey>(
    key: K,
    options: {
        body?: BodyOf<K>;
        jwt?: string;
        params?: Record<string, string>;
    } = {},
): Promise<ReplyOf<K>> {
    const [method = "GET", pattern = "/"] = key.split(" ");
    const path = pattern.replace(/:(\w+)/g, (_, name: string) =>
        encodeURIComponent(options.params?.[name] ?? ""),
    );
    const headers: Record<string, string> = { accept: "application/json" };
    if (options.body !== undefined) headers["content-type"] = "application/json";
    if (options.jwt) headers.authorization = `Bearer ${options.jwt}`;
    let response: Response;
    try {
        response = await fetch(`${apiUrl()}${path}`, {
            method,
            headers,
            ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
        });
    } catch {
        throw new ApiError("offline");
    }
    if (!response.ok) {
        const parsed = ErrorBody.safeParse(await response.json().catch(() => null));
        if (!parsed.success) throw new ApiError("server_error");
        const { code, message, suggestions, field } = parsed.data.error;
        throw new ApiError(code, {
            ...(message ? { message } : {}),
            ...(suggestions ? { suggestions } : {}),
            ...(field ? { field } : {}),
        });
    }
    const schema = ROUTES[key].reply;
    if (schema === null || response.status === 204) return null as ReplyOf<K>;
    const parsed = schema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new ApiError("server_error", { message: parsed.error.message });
    return parsed.data as ReplyOf<K>;
}
