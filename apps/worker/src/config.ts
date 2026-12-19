import { driverName, type DriverName } from "@rally/db/driver";

/** The Worker's plain-text settings, from wrangler.jsonc's vars and from .dev.vars locally. */
export type ConfigVars = {
    RALLY_ENV?: string;
    RALLY_STAND_INS?: string;
    NEON_AUTH_BASE_URL?: string;
    SITE_URL?: string;
    FAKES_URL?: string;
    MAILPIT_URL?: string;
    APPLE_SIGN_IN?: string;
    DATABASE_DRIVER?: string;
    NEON_HTTP_URL?: string;
    /** The Worker's Ed25519 key for guest tokens, base64 PKCS #8. A secret. */
    GUEST_JWT_KEY?: string;
    /** Resend's API key for the sign-in and account emails. A secret. */
    RESEND_API_KEY?: string;
    /** The sender, such as `Rally <signin@rally.app>`. */
    EMAIL_FROM?: string;
    /** The bundle id and Android package, pending the name check. */
    RALLY_APP_ID?: string;
    /** Sign in with Apple: the team, the key and its id, and the Services ID Neon redirects with. */
    APPLE_TEAM_ID?: string;
    APPLE_KEY_ID?: string;
    APPLE_PRIVATE_KEY?: string;
    APPLE_SERVICES_ID?: string;
    /** `production` or `development`, the App Attest environment the build was signed for. */
    APP_ATTEST_ENVIRONMENT?: string;
    /** Expo's access token for push, when enhanced push security is on. A secret. */
    EXPO_ACCESS_TOKEN?: string;
    /** The Google service account that decodes Play Integrity tokens. The key is a secret. */
    PLAY_INTEGRITY_CLIENT_EMAIL?: string;
    PLAY_INTEGRITY_PRIVATE_KEY?: string;
    /** The Authorization value RevenueCat sends with its webhook. A secret. */
    REVENUECAT_WEBHOOK_AUTH?: string;
    /** Cloudflare Access: the team domain, such as `https://rally.cloudflareaccess.com`. */
    ACCESS_TEAM_DOMAIN?: string;
    /** The Access application's audience (AUD) tag for the admin host. */
    ACCESS_AUD?: string;
    /** Sentry's DSN for the Worker. Unset, errors are only logged by Cloudflare. */
    SENTRY_DSN?: string;
};

export type Config = {
    environment: "development" | "test" | "staging" | "production";
    /** Stand-in auth, fakes and Mailpit in place of Neon Auth, Resend, RevenueCat and Expo. */
    standIns: boolean;
    siteUrl: string;
    /**
     * How Apple sign-in runs. `redirect` (the default) is Neon's documented web flow with the
     * handoff, as for Google. `native` sends the iOS idToken to Neon's sign-in/social, which Neon
     * doesn't document; it is turned on only once neon-smoke passes against the branch.
     */
    appleSignIn: "redirect" | "native";
    /** `pg` through Hyperdrive, or Neon's serverless driver over HTTP with NEON_HTTP_URL. */
    databaseDriver: DriverName;
};

const ENVIRONMENTS = ["development", "test", "staging", "production"] as const;

const ACCESS_TEAM = /^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/;

const LOCAL = /localhost|127\.0\.0\.1|\.localhost\b|10\.0\.2\.2/;

/**
 * Reads and checks the settings on every request. A deployed Worker refuses to serve with the
 * stand-ins on or with local addresses, so a missing secret can't quietly fall back to them.
 */
export function readConfig(vars: ConfigVars): Config {
    const environment = ENVIRONMENTS.find((name) => name === (vars.RALLY_ENV ?? "development"));
    if (!environment) throw new Error(`RALLY_ENV must be one of ${ENVIRONMENTS.join(", ")}.`);
    const standIns = vars.RALLY_STAND_INS === "1";
    const siteUrl = vars.SITE_URL?.trim() || "https://rally.app";
    const deployed = environment === "staging" || environment === "production";
    if (deployed && standIns) {
        throw new Error(`RALLY_STAND_INS must be off in ${environment}.`);
    }
    const appleSignIn = vars.APPLE_SIGN_IN?.trim() || "redirect";
    if (appleSignIn !== "redirect" && appleSignIn !== "native") {
        throw new Error("APPLE_SIGN_IN must be redirect or native.");
    }
    const attest = vars.APP_ATTEST_ENVIRONMENT?.trim() || "production";
    if (attest !== "production" && attest !== "development") {
        throw new Error("APP_ATTEST_ENVIRONMENT must be production or development.");
    }
    const databaseDriver = driverName(vars.DATABASE_DRIVER);
    if (databaseDriver === "http" && !vars.NEON_HTTP_URL?.startsWith("postgres")) {
        throw new Error(
            "DATABASE_DRIVER http needs NEON_HTTP_URL, Neon's pooled connection string.",
        );
    }
    if (deployed) {
        for (const [name, value] of [
            ["NEON_AUTH_BASE_URL", vars.NEON_AUTH_BASE_URL],
            ["SITE_URL", siteUrl],
        ] as const) {
            if (!value || !value.startsWith("https://") || LOCAL.test(value)) {
                throw new Error(`${name} must be a public https address in ${environment}.`);
            }
        }
        for (const name of [
            "GUEST_JWT_KEY",
            "RESEND_API_KEY",
            "EMAIL_FROM",
            "REVENUECAT_WEBHOOK_AUTH",
            "ACCESS_AUD",
        ] as const) {
            if (!vars[name]?.trim()) throw new Error(`${name} must be set in ${environment}.`);
        }
        if (!ACCESS_TEAM.test(vars.ACCESS_TEAM_DOMAIN?.trim() ?? "")) {
            throw new Error(
                `ACCESS_TEAM_DOMAIN must be https://<team>.cloudflareaccess.com in ${environment}.`,
            );
        }
    }
    return { environment, standIns, siteUrl, appleSignIn, databaseDriver };
}
