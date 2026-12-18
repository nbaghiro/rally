/** The Worker's plain-text settings, from wrangler.jsonc's vars and from .dev.vars locally. */
export type ConfigVars = {
    RALLY_ENV?: string;
    RALLY_STAND_INS?: string;
    NEON_AUTH_BASE_URL?: string;
    SITE_URL?: string;
    FAKES_URL?: string;
    MAILPIT_URL?: string;
};

export type Config = {
    environment: "development" | "test" | "staging" | "production";
    /** Stand-in auth, fakes and Mailpit in place of Neon Auth, Resend, RevenueCat and Expo. */
    standIns: boolean;
    siteUrl: string;
};

const ENVIRONMENTS = ["development", "test", "staging", "production"] as const;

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
    if (deployed) {
        for (const [name, value] of [
            ["NEON_AUTH_BASE_URL", vars.NEON_AUTH_BASE_URL],
            ["SITE_URL", siteUrl],
        ] as const) {
            if (!value || !value.startsWith("https://") || LOCAL.test(value)) {
                throw new Error(`${name} must be a public https address in ${environment}.`);
            }
        }
    }
    return { environment, standIns, siteUrl };
}
