import { describe, expect, it, jest } from "@jest/globals";
import type { Breadcrumb, ErrorEvent } from "@sentry/react-native";

jest.mock("@sentry/react-native", () => ({ init: jest.fn(), wrap: jest.fn() }));

import { crashDsn, crashOptions } from "./crash.ts";

const DSN = "https://abc123@o1.ingest.sentry.io/42";

describe("crash reports", () => {
    it("are off without a DSN, with the local stand-ins or with a DSN of the wrong shape", () => {
        expect(crashDsn({})).toBeNull();
        expect(crashDsn({ dsn: " " })).toBeNull();
        expect(crashDsn({ dsn: DSN, fakes: "http://localhost:9509" })).toBeNull();
        expect(crashDsn({ dsn: "http://abc@localhost/42" })).toBeNull();
        expect(crashDsn({ dsn: ` ${DSN} ` })).toBe(DSN);
    });

    it("never send screenshots, the view hierarchy or default personal data", () => {
        const options = crashOptions(DSN, "production");
        expect(options.sendDefaultPii).toBe(false);
        expect(options.attachScreenshot).toBe(false);
        expect(options.attachViewHierarchy).toBe(false);
        expect(options.environment).toBe("production");
    });

    it("scrub every event before it is sent", () => {
        const options = crashOptions(DSN, "production");
        const event = {
            type: undefined,
            message: "Sign-in failed for amara@example.com",
            user: { id: "0193e1a0-0000-7000-8000-000000000002" },
            contexts: { device: { name: "Amara's iPhone", model: "iPhone18,1" } },
            request: { url: "https://api.rally.app/v1/live?jwt=eyJa.eyJb.c" },
        } as ErrorEvent;
        const sent = options.beforeSend?.(event, {}) as ErrorEvent;
        expect(sent.message).toBe("Sign-in failed for [email]");
        expect(sent.user).toBeUndefined();
        expect(sent.contexts?.device).toEqual({ model: "iPhone18,1" });
        expect(sent.request?.url).toBe("/v1/live");
    });

    it("scrub breadcrumbs and drop console ones", () => {
        const options = crashOptions(DSN, "production");
        const nav: Breadcrumb = { category: "navigation", data: { to: "/u/amara" } };
        expect(options.beforeBreadcrumb?.(nav)?.data).toEqual({ to: "/u/[name]" });
        expect(options.beforeBreadcrumb?.({ category: "console", message: "x" })).toBeNull();
    });
});
