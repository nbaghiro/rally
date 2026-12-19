import { Hono } from "hono";
import { SignJWT, exportJWK, generateKeyPair } from "jose";

/**
 * A stand-in for Cloudflare Access, the issuer the Worker trusts for admin routes while the
 * stand-ins are on. It publishes its certs where Access does (`/cdn-cgi/access/certs` under the
 * issuer) and signs RS256 tokens with the `email` claim, the audience `rally-local-access` and
 * the issuer `<fakes url>/access`. The admin console asks `POST /access/token` for one and sends
 * it in `Cf-Access-Jwt-Assertion`. A deployed Worker never trusts this issuer.
 */

export const ACCESS_AUDIENCE = "rally-local-access";

const KID = "access-stand-in-1";

export async function accessFake(url: string): Promise<Hono> {
    const app = new Hono();
    const issuer = `${url}/access`;
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    const jwk = { ...(await exportJWK(publicKey)), kid: KID, alg: "RS256", use: "sig" };

    app.get("/access/cdn-cgi/access/certs", (c) =>
        c.json({ keys: [jwk], public_cert: { kid: KID }, public_certs: [] }),
    );

    app.post("/access/token", async (c) => {
        const body = (await c.req.json().catch(() => ({}))) as { email?: unknown };
        const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
        if (!/^[^@\s]+@[^@\s]+$/.test(email)) return c.json({ error: "email is required" }, 400);
        const token = await new SignJWT({ email, type: "app" })
            .setProtectedHeader({ alg: "RS256", kid: KID })
            .setIssuer(issuer)
            .setAudience(ACCESS_AUDIENCE)
            .setSubject(email)
            .setIssuedAt()
            .setExpirationTime("24h")
            .sign(privateKey);
        return c.json({ token });
    });

    return app;
}
