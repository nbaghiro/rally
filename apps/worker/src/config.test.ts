import { describe, expect, it } from "vitest";

import { readConfig } from "./config.ts";

describe("readConfig", () => {
    it("runs locally with the stand-ins", () => {
        expect(readConfig({ RALLY_STAND_INS: "1" })).toEqual({
            environment: "development",
            standIns: true,
            siteUrl: "https://rally.app",
            appleSignIn: "redirect",
            databaseDriver: "pg",
        });
    });

    it("keeps native Apple sign-in and the HTTP driver behind settings", () => {
        const config = readConfig({
            APPLE_SIGN_IN: "native",
            DATABASE_DRIVER: "http",
            NEON_HTTP_URL: "postgres://user@ep-example-pooler.neon.tech/neondb",
        });
        expect(config.appleSignIn).toBe("native");
        expect(config.databaseDriver).toBe("http");
        expect(() => readConfig({ APPLE_SIGN_IN: "popup" })).toThrow(/APPLE_SIGN_IN/);
        expect(() => readConfig({ DATABASE_DRIVER: "http" })).toThrow(/NEON_HTTP_URL/);
        expect(() => readConfig({ DATABASE_DRIVER: "tcp" })).toThrow(/DATABASE_DRIVER/);
    });

    it("refuses the stand-ins in production and staging", () => {
        for (const env of ["production", "staging"]) {
            expect(() => readConfig({ RALLY_ENV: env, RALLY_STAND_INS: "1" })).toThrow(
                /RALLY_STAND_INS/,
            );
        }
    });

    it("refuses local addresses when deployed", () => {
        expect(() =>
            readConfig({
                RALLY_ENV: "production",
                NEON_AUTH_BASE_URL: "http://localhost:9501/fake/neon",
                SITE_URL: "https://rally.app",
                GUEST_JWT_KEY: "a2V5",
            }),
        ).toThrow(/NEON_AUTH_BASE_URL/);
    });

    it("accepts a production setup", () => {
        const config = readConfig({
            RALLY_ENV: "production",
            NEON_AUTH_BASE_URL: "https://ep-example.neonauth.us-east-2.aws.neon.tech/neondb/auth",
            SITE_URL: "https://rally.app",
            GUEST_JWT_KEY: "a2V5",
            RESEND_API_KEY: "re_example",
            EMAIL_FROM: "Rally <signin@rally.app>",
            REVENUECAT_WEBHOOK_AUTH: "Bearer example",
            ACCESS_TEAM_DOMAIN: "https://rally.cloudflareaccess.com",
            ACCESS_AUD: "example-aud",
        });
        expect(config.standIns).toBe(false);
    });

    it("refuses to start without the RevenueCat check or Cloudflare Access when deployed", () => {
        const base = {
            RALLY_ENV: "production",
            NEON_AUTH_BASE_URL: "https://ep-example.neonauth.us-east-2.aws.neon.tech/neondb/auth",
            SITE_URL: "https://rally.app",
            GUEST_JWT_KEY: "a2V5",
            RESEND_API_KEY: "re_example",
            EMAIL_FROM: "Rally <signin@rally.app>",
        };
        expect(() => readConfig(base)).toThrow(/REVENUECAT_WEBHOOK_AUTH/);
        const paid = { ...base, REVENUECAT_WEBHOOK_AUTH: "Bearer example" };
        expect(() => readConfig(paid)).toThrow(/ACCESS_AUD/);
        for (const domain of ["", "http://localhost:9509/access", "https://example.com"]) {
            expect(() =>
                readConfig({ ...paid, ACCESS_AUD: "aud", ACCESS_TEAM_DOMAIN: domain }),
            ).toThrow(/ACCESS_TEAM_DOMAIN/);
        }
    });

    it("refuses to start without email when deployed", () => {
        const base = {
            RALLY_ENV: "production",
            NEON_AUTH_BASE_URL: "https://ep-example.neonauth.us-east-2.aws.neon.tech/neondb/auth",
            SITE_URL: "https://rally.app",
            GUEST_JWT_KEY: "a2V5",
        };
        expect(() => readConfig(base)).toThrow(/RESEND_API_KEY/);
        expect(() => readConfig({ ...base, RESEND_API_KEY: "re_example" })).toThrow(/EMAIL_FROM/);
    });

    it("refuses an unknown App Attest environment", () => {
        expect(() => readConfig({ APP_ATTEST_ENVIRONMENT: "sandbox" })).toThrow(/APP_ATTEST/);
    });

    it("refuses to sign guest tokens without a key when deployed", () => {
        expect(() =>
            readConfig({
                RALLY_ENV: "production",
                NEON_AUTH_BASE_URL:
                    "https://ep-example.neonauth.us-east-2.aws.neon.tech/neondb/auth",
                SITE_URL: "https://rally.app",
            }),
        ).toThrow(/GUEST_JWT_KEY/);
    });

    it("refuses an unknown environment", () => {
        expect(() => readConfig({ RALLY_ENV: "prod" })).toThrow(/RALLY_ENV/);
    });
});
