import * as Sentry from "@sentry/browser";

import { scrubReport } from "@rally/contract/scrub";

// Errors in the console go to Sentry like the Worker's and the app's: no user, no staff email,
// no query strings, every message and breadcrumb scrubbed. Off without a DSN and in Vite's dev
// server, where the console signs in through the local stand-ins.

type CrashEnv = { dsn?: string | undefined; dev: boolean };

/** The DSN to report to, or null when this build doesn't report. */
export function crashDsn(env: CrashEnv): string | null {
    const dsn = env.dsn?.trim() ?? "";
    if (!dsn || env.dev) return null;
    return /^https:\/\/[^@/\s]+@[^/\s]+\/\d+$/.test(dsn) ? dsn : null;
}

export function crashOptions(dsn: string): Sentry.BrowserOptions {
    return {
        dsn,
        environment: "admin",
        sendDefaultPii: false,
        tracesSampleRate: 0,
        maxBreadcrumbs: 50,
        beforeSend: (event) => scrubReport(event),
        beforeBreadcrumb: (breadcrumb) =>
            breadcrumb.category === "console" ? null : scrubReport(breadcrumb),
    };
}

/** Starts reporting errors before the console renders. Returns whether it is on. */
export function startCrashReports(): boolean {
    const dsn = crashDsn({ dsn: import.meta.env.VITE_SENTRY_DSN, dev: import.meta.env.DEV });
    if (!dsn) return false;
    Sentry.init(crashOptions(dsn));
    return true;
}
