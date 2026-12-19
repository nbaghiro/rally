import type { ErrorEvent } from "@sentry/browser";
import { describe, expect, it } from "vitest";

import { crashDsn, crashOptions } from "./crash.ts";

const DSN = "https://abc123@o1.ingest.sentry.io/42";

describe("console crash reports", () => {
    it("are off without a DSN, in the dev server or with a DSN of the wrong shape", () => {
        expect(crashDsn({ dev: false })).toBeNull();
        expect(crashDsn({ dsn: DSN, dev: true })).toBeNull();
        expect(crashDsn({ dsn: "nonsense", dev: false })).toBeNull();
        expect(crashDsn({ dsn: DSN, dev: false })).toBe(DSN);
    });

    it("scrub the staff member and the players on screen out of every event", () => {
        const options = crashOptions(DSN);
        expect(options.sendDefaultPii).toBe(false);
        const event = {
            type: undefined,
            message: "Hold failed for 0193e1a0-0000-7000-8000-000000000002",
            user: { email: "staff@rally.app" },
            request: { url: "https://admin.rally.app/v1/admin/players?q=amara@example.com" },
        } as ErrorEvent;
        const sent = options.beforeSend?.(event, {}) as ErrorEvent;
        expect(sent.message).toBe("Hold failed for [id]");
        expect(sent.user).toBeUndefined();
        expect(sent.request?.url).toBe("/v1/admin/players");
        expect(options.beforeBreadcrumb?.({ category: "console", message: "x" })).toBeNull();
    });
});
