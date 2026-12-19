import * as Sentry from "@sentry/react-native";
import Constants from "expo-constants";

import { scrubReport } from "@rally/contract/scrub";

/**
 * Crash reports go to Sentry with personal data scrubbed (product.md 6.3): no user, no device
 * name, no screenshots or view hierarchy, no query strings, and every message and breadcrumb
 * passed through the shared scrubber. Reporting is off without a DSN and in development builds
 * that use the local stand-ins.
 */

type CrashEnv = { dsn?: string | undefined; fakes?: string | undefined };

/** The DSN to report to, or null when this build doesn't report. */
export function crashDsn(env: CrashEnv): string | null {
    const dsn = env.dsn?.trim() ?? "";
    if (!dsn || env.fakes?.trim()) return null;
    return /^https:\/\/[^@/\s]+@[^/\s]+\/\d+$/.test(dsn) ? dsn : null;
}

export function crashOptions(dsn: string, environment: string): Sentry.ReactNativeOptions {
    return {
        dsn,
        environment,
        sendDefaultPii: false,
        attachScreenshot: false,
        attachViewHierarchy: false,
        reportAccessibilityIdentifier: false,
        enableCaptureFailedRequests: false,
        enableAutoSessionTracking: true,
        tracesSampleRate: 0,
        maxBreadcrumbs: 50,
        beforeSend: (event) => scrubReport(event),
        beforeBreadcrumb: (breadcrumb) =>
            breadcrumb.category === "console" ? null : scrubReport(breadcrumb),
    };
}

/** Starts reporting crashes, once, before anything else runs. Returns whether it is on. */
export function startCrashReports(): boolean {
    const dsn = crashDsn({
        dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
        fakes: process.env.EXPO_PUBLIC_FAKES_URL,
    });
    if (!dsn) return false;
    const environment = String(Constants.expoConfig?.extra?.environment ?? "production");
    Sentry.init(crashOptions(dsn, environment));
    return true;
}
