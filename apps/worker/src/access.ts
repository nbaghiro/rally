// Cloudflare Access in front of the admin console. Access signs in staff with SSO and two-factor
// and puts its JWT in `Cf-Access-Jwt-Assertion` (and the `CF_Authorization` cookie); the Worker
// checks it against the team's certs and the Access application's audience, then looks the email
// up in `staff`. With the stand-ins on, the issuer is the fakes on 9509 instead, which a deployed
// Worker refuses to start with.
import { createRemoteJWKSet, jwtVerify } from "jose";

import { ACCESS_HEADER, type StaffRole } from "@rally/contract/admin";
import type { Driver } from "@rally/db/driver";
import { staffRole } from "@rally/db/safety";

import { ApiError } from "./api.ts";
import { readConfig } from "./config.ts";
import type { Env } from "./env.ts";

/** The audience the fakes' Access stand-in signs for. */
export const ACCESS_STAND_IN_AUD = "rally-local-access";

export type Staff = { email: string; role: StaffRole };

type Issuer = { issuer: string; audience: string };

function issuerFor(env: Env): Issuer {
    if (readConfig(env).standIns) {
        const fakes = (env.FAKES_URL?.trim() || "http://localhost:9509").replace(/\/$/, "");
        return { issuer: `${fakes}/access`, audience: ACCESS_STAND_IN_AUD };
    }
    const issuer = env.ACCESS_TEAM_DOMAIN?.trim().replace(/\/$/, "");
    const audience = env.ACCESS_AUD?.trim();
    if (!issuer || !audience) throw new ApiError("unauthorized", "Cloudflare Access isn't set up.");
    return { issuer, audience };
}

const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function certs(issuer: string) {
    let set = keySets.get(issuer);
    if (!set) {
        set = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
        keySets.set(issuer, set);
    }
    return set;
}

function assertion(request: Request): string | null {
    const header = request.headers.get(ACCESS_HEADER)?.trim();
    if (header) return header;
    for (const part of (request.headers.get("cookie") ?? "").split(/;\s*/)) {
        if (part.startsWith("CF_Authorization=")) return part.slice("CF_Authorization=".length);
    }
    return null;
}

/** The staff member's email from a valid Access token, or null. */
export async function accessEmail(env: Env, request: Request): Promise<string | null> {
    const token = assertion(request);
    if (!token) return null;
    const { issuer, audience } = issuerFor(env);
    try {
        const { payload } = await jwtVerify(token, certs(issuer), {
            issuer,
            audience,
            algorithms: ["RS256"],
        });
        return typeof payload.email === "string" ? payload.email.toLowerCase() : null;
    } catch {
        return null;
    }
}

/** The caller as a member of staff: a valid Access token and a row in `staff`. */
export async function staffFor(env: Env, db: Driver, request: Request): Promise<Staff> {
    const email = await accessEmail(env, request);
    if (!email) throw new ApiError("unauthorized", "Sign in through Cloudflare Access.");
    const role = await staffRole(db, email);
    if (!role) throw new ApiError("forbidden", "This address isn't on the staff list.");
    return { email, role };
}
