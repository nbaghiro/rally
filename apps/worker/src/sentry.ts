// Crash and error reports to Sentry through its envelope endpoint, with personal data scrubbed
// before anything leaves the Worker: no addresses, tokens, ids, query strings, IPs or request
// headers. Without SENTRY_DSN, or with the stand-ins on, reporting does nothing.
import { scrub, scrubPath } from "@rally/contract/scrub";

import { readConfig, type ConfigVars } from "./config.ts";

type Dsn = { endpoint: string; key: string; dsn: string };

export function parseDsn(dsn: string): Dsn | null {
    try {
        const url = new URL(dsn);
        const project = url.pathname.replace(/^\//, "");
        if (url.protocol !== "https:" || !url.username || !/^\d+$/.test(project)) return null;
        return {
            endpoint: `${url.origin}/api/${project}/envelope/`,
            key: url.username,
            dsn,
        };
    } catch {
        return null;
    }
}

export type ErrorReport = {
    error: unknown;
    /** Where it happened: a route such as `GET /v1/lobby`, a job or an object. */
    where: string;
    /** The request's URL, of which only the scrubbed path is sent. */
    url?: string;
};

/** The Sentry event for an error, scrubbed. */
export function sentryEvent(report: ErrorReport, environment: string, at: number) {
    const error =
        report.error instanceof Error ? report.error : new Error(String(report.error ?? "Unknown"));
    const frames = (error.stack ?? "")
        .split("\n")
        .slice(1, 30)
        .map((line) => ({ function: scrub(line.trim()) }))
        .reverse();
    return {
        event_id: crypto.randomUUID().replace(/-/g, ""),
        timestamp: at / 1000,
        platform: "javascript",
        level: "error",
        environment,
        server_name: "rally-worker",
        transaction: scrub(report.where),
        exception: {
            values: [
                {
                    type: error.name,
                    value: scrub(error.message),
                    ...(frames.length > 0 ? { stacktrace: { frames } } : {}),
                },
            ],
        },
        ...(report.url ? { request: { url: scrubPath(report.url) } } : {}),
        user: { ip_address: null },
    };
}

/** Sends an error to Sentry, or does nothing locally. Never throws. */
export async function reportError(env: ConfigVars, report: ErrorReport): Promise<boolean> {
    let config;
    try {
        config = readConfig(env);
    } catch {
        return false;
    }
    const dsn = config.standIns ? null : parseDsn(env.SENTRY_DSN?.trim() ?? "");
    if (!dsn) return false;
    const event = sentryEvent(report, config.environment, Date.now());
    const envelope = [
        JSON.stringify({
            event_id: event.event_id,
            dsn: dsn.dsn,
            sent_at: new Date().toISOString(),
        }),
        JSON.stringify({ type: "event" }),
        JSON.stringify(event),
    ].join("\n");
    try {
        const response = await fetch(dsn.endpoint, {
            method: "POST",
            headers: {
                "content-type": "application/x-sentry-envelope",
                "x-sentry-auth": `Sentry sentry_version=7, sentry_key=${dsn.key}, sentry_client=rally-worker/1.0`,
            },
            body: envelope,
        });
        return response.ok;
    } catch {
        return false;
    }
}
