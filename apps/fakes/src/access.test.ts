import { createRemoteJWKSet, jwtVerify } from "jose";
import { afterEach, describe, expect, it } from "vitest";

import { ACCESS_AUDIENCE } from "./access.ts";
import { startFakes, type Fakes } from "./server.ts";

let fakes: Fakes | null = null;

afterEach(async () => {
    await fakes?.close();
    fakes = null;
});

describe("Cloudflare Access stand-in", () => {
    it("signs tokens its published certs verify, with the email claim", async () => {
        fakes = await startFakes();
        const reply = await fetch(`${fakes.url}/access/token`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ email: "Admin@Rally.Localhost" }),
        });
        const { token } = (await reply.json()) as { token: string };
        const issuer = `${fakes.url}/access`;
        const certs = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
        const { payload } = await jwtVerify(token, certs, {
            issuer,
            audience: ACCESS_AUDIENCE,
            algorithms: ["RS256"],
        });
        expect(payload.email).toBe("admin@rally.localhost");
    });

    it("needs an email address", async () => {
        fakes = await startFakes();
        const reply = await fetch(`${fakes.url}/access/token`, { method: "POST", body: "{}" });
        expect(reply.status).toBe(400);
    });
});
