import { createHash, randomBytes } from "node:crypto";

import { Hono, type Context } from "hono";
import { html } from "hono/html";
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK } from "jose";

/**
 * Stand-ins for Sign in with Apple and Sign in with Google, for local runs and tests only. Each
 * serves its signing keys as a JWKS, an authorize page that asks for an email address, a token
 * endpoint for the code it hands back, and a direct token route for test scripts. Only the
 * Worker's stand-in auth trusts these tokens, and it refuses to run when deployed.
 */

type Provider = "apple" | "google";

type Key = { privateKey: CryptoKey; jwk: JWK; kid: string };

type Grant = { email: string; audience: string; nonce: string | null };

const DEFAULT_AUDIENCE: Record<Provider, string> = {
    apple: "app.rally.duels",
    google: "rally-local.apps.googleusercontent.com",
};

async function makeKey(): Promise<Key> {
    const { privateKey, publicKey } = await generateKeyPair("RS256", { extractable: true });
    const kid = randomBytes(8).toString("hex");
    const jwk = { ...(await exportJWK(publicKey)), kid, alg: "RS256", use: "sig" };
    return { privateKey, jwk, kid };
}

/** The same email always maps to the same subject, as it would with a real account. */
export function fakeSubject(provider: Provider, email: string): string {
    const hash = createHash("sha256").update(`${provider}:${email.toLowerCase()}`).digest("hex");
    return provider === "apple"
        ? `001${hash.slice(0, 6)}.${hash.slice(6, 38)}.0101`
        : hash.slice(0, 21);
}

/** A revocation the Apple stand-in received, for tests to check. */
export type Revocation = { token: string; clientId: string; hint: string };

export async function oauthFakes(baseUrl: string, revoked: Revocation[] = []): Promise<Hono> {
    const keys: Record<Provider, Key> = { apple: await makeKey(), google: await makeKey() };
    const grants = new Map<string, Grant>();
    const refreshTokens = new Set<string>();
    const app = new Hono();

    async function issue(provider: Provider, grant: Grant): Promise<string> {
        const key = keys[provider];
        const email = grant.email.toLowerCase();
        const claims: Record<string, unknown> = {
            email,
            // Apple sends this as a string; Google as a boolean.
            email_verified: provider === "apple" ? "true" : true,
        };
        if (grant.nonce) claims.nonce = grant.nonce;
        if (provider === "google") claims.name = email.split("@")[0];
        return new SignJWT(claims)
            .setProtectedHeader({ alg: "RS256", kid: key.kid })
            .setIssuer(`${baseUrl}/${provider}`)
            .setAudience(grant.audience)
            .setSubject(fakeSubject(provider, email))
            .setIssuedAt()
            .setExpirationTime("10m")
            .sign(key.privateKey);
    }

    for (const provider of ["apple", "google"] as const) {
        const jwksPath = provider === "apple" ? "/apple/auth/keys" : "/google/oauth2/v3/certs";
        app.get(jwksPath, (c) => c.json({ keys: [keys[provider].jwk] }));

        app.post(`/${provider}/test/token`, async (c) => {
            const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
            const email = typeof body.email === "string" ? body.email : "";
            if (!email.includes("@")) return c.json({ error: "email is required" }, 400);
            const audience =
                typeof body.audience === "string" ? body.audience : DEFAULT_AUDIENCE[provider];
            const nonce = typeof body.nonce === "string" ? body.nonce : null;
            const grant = { email, audience, nonce };
            // The authorization code the native button also returns, for the token exchange.
            const code = randomBytes(16).toString("hex");
            grants.set(code, grant);
            return c.json({ id_token: await issue(provider, grant), code });
        });

        app.get(`/${provider}/authorize`, (c) => {
            const query = c.req.query();
            const label = provider === "apple" ? "Apple" : "Google";
            return c.html(
                html`<!doctype html>
                    <html lang="en">
                        <head>
                            <meta charset="utf-8" />
                            <meta name="viewport" content="width=device-width, initial-scale=1" />
                            <title>Test sign-in with ${label}</title>
                        </head>
                        <body style="font-family: system-ui; max-width: 28rem; margin: 3rem auto">
                            <h1>Test sign-in with ${label}</h1>
                            <p>This local page stands in for ${label} during development.</p>
                            <form method="post">
                                ${Object.entries(query).map(
                                    ([name, value]) =>
                                        html`<input
                                            type="hidden"
                                            name="${name}"
                                            value="${value}"
                                        />`,
                                )}
                                <label>
                                    Email
                                    <input name="email" type="email" value="player@example.com" />
                                </label>
                                <button type="submit">Continue</button>
                            </form>
                        </body>
                    </html>`,
            );
        });

        app.post(`/${provider}/authorize`, async (c) => {
            const form = await c.req.parseBody();
            const field = (name: string) => (typeof form[name] === "string" ? form[name] : "");
            const redirect = field("redirect_uri");
            if (!redirect) return c.text("redirect_uri is required", 400);
            const grant: Grant = {
                email: field("email") || "player@example.com",
                audience: field("client_id") || DEFAULT_AUDIENCE[provider],
                nonce: field("nonce") || null,
            };
            const target = new URL(redirect);
            const params = new URLSearchParams();
            if (field("state")) params.set("state", field("state"));
            if (field("response_type").includes("id_token")) {
                params.set("id_token", await issue(provider, grant));
                target.hash = params.toString();
            } else {
                const code = randomBytes(16).toString("hex");
                grants.set(code, grant);
                params.set("code", code);
                for (const [name, value] of params) target.searchParams.set(name, value);
            }
            return c.redirect(target.toString(), 302);
        });

        const token = async (c: Context) => {
            const form = await c.req.parseBody();
            const code = typeof form.code === "string" ? form.code : "";
            const grant = grants.get(code);
            if (!grant) return c.json({ error: "invalid_grant" }, 400);
            grants.delete(code);
            const refresh = randomBytes(16).toString("hex");
            refreshTokens.add(refresh);
            return c.json({
                access_token: randomBytes(16).toString("hex"),
                token_type: "Bearer",
                expires_in: 3600,
                refresh_token: refresh,
                id_token: await issue(provider, grant),
            });
        };
        app.post(`/${provider}/token`, token);
        if (provider === "apple") app.post("/apple/auth/token", token);
    }

    // Apple's revoke endpoint answers 200 for any token, as Apple's does.
    app.post("/apple/auth/revoke", async (c) => {
        const form = await c.req.parseBody();
        const field = (name: string) => (typeof form[name] === "string" ? form[name] : "");
        if (!field("token") || !field("client_id") || !field("client_secret")) {
            return c.json({ error: "invalid_request" }, 400);
        }
        revoked.push({
            token: field("token"),
            clientId: field("client_id"),
            hint: field("token_type_hint"),
        });
        refreshTokens.delete(field("token"));
        return c.body(null, 200);
    });

    app.get("/apple/test/revocations", (c) => c.json(revoked));

    return app;
}
