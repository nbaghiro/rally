import { describe, expect, it } from "vitest";

import { readConfig } from "./config.ts";

describe("readConfig", () => {
    it("runs locally with the stand-ins", () => {
        expect(readConfig({ RALLY_STAND_INS: "1" })).toEqual({
            environment: "development",
            standIns: true,
            siteUrl: "https://rally.app",
        });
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
            }),
        ).toThrow(/NEON_AUTH_BASE_URL/);
    });

    it("accepts a production setup", () => {
        const config = readConfig({
            RALLY_ENV: "production",
            NEON_AUTH_BASE_URL: "https://ep-example.neonauth.us-east-2.aws.neon.tech/neondb/auth",
            SITE_URL: "https://rally.app",
        });
        expect(config.standIns).toBe(false);
    });

    it("refuses an unknown environment", () => {
        expect(() => readConfig({ RALLY_ENV: "prod" })).toThrow(/RALLY_ENV/);
    });
});
