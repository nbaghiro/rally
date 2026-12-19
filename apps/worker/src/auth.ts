// Who is calling. HTTP requests carry a JWT as a bearer header and sockets carry it as the
// `bearer.<jwt>` subprotocol. Account tokens come from Neon Auth and are checked against its JWKS
// (the Worker's own stand-in locally); guest tokens are signed by the Worker itself. Objects never
// see a token: the Worker passes the verified player id in an internal header.
import {
    createLocalJWKSet,
    createRemoteJWKSet,
    customFetch,
    decodeJwt,
    exportJWK,
    jwtVerify,
    SignJWT,
    type JWK,
} from "jose";

import { Claims, GUEST_ISSUER } from "@rally/contract/auth";
import { bearerFromProtocols } from "@rally/contract/protocol";

import { now } from "./clock.ts";
import { readConfig } from "./config.ts";
import type { Env } from "./env.ts";
import { standInNeon } from "./fakes.ts";

export type Identity = {
    playerId: string;
    guest: boolean;
    /** The account's email from the Neon JWT, when it carries one. */
    email?: string | null;
};

export const GUEST_DAYS = 30;
const GUEST_KID = "guest-1";

type KeyPair = { privateKey: CryptoKey; jwk: JWK };

const PKCS8_ED25519 = [
    0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20,
];

/** An Ed25519 key pair from PKCS #8 bytes, with its public JWK. */
export async function ed25519(pkcs8: Uint8Array<ArrayBuffer>, kid: string): Promise<KeyPair> {
    const privateKey = await crypto.subtle.importKey("pkcs8", pkcs8, { name: "Ed25519" }, true, [
        "sign",
    ]);
    const { x } = await exportJWK(privateKey);
    if (!x) throw new Error("No public key in the exported JWK.");
    return { privateKey, jwk: { kty: "OKP", crv: "Ed25519", x, kid, alg: "EdDSA", use: "sig" } };
}

/** A fixed development key from a label, so local tokens survive restarts. Stand-ins only. */
export async function devKey(label: string, kid: string): Promise<KeyPair> {
    const seed = new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(label)),
    );
    return ed25519(new Uint8Array([...PKCS8_ED25519, ...seed]), kid);
}

let guestKey: { source: string; pair: Promise<KeyPair> } | null = null;

/** The guest signing key: GUEST_JWT_KEY (base64 PKCS #8) when set, the dev key with stand-ins. */
function guestPair(env: Env): Promise<KeyPair> {
    const source = env.GUEST_JWT_KEY?.trim() ?? "";
    if (guestKey?.source === source) return guestKey.pair;
    let pair: Promise<KeyPair>;
    if (source) {
        const bytes = Uint8Array.from(atob(source), (c) => c.charCodeAt(0));
        pair = ed25519(bytes, GUEST_KID);
    } else if (readConfig(env).standIns) {
        pair = devKey("rally guest tokens, development only", GUEST_KID);
    } else {
        throw new Error("GUEST_JWT_KEY is needed to sign guest tokens.");
    }
    guestKey = { source, pair };
    return pair;
}

/** A guest JWT for 30 days. */
export async function signGuest(env: Env, playerId: string): Promise<{ jwt: string; exp: number }> {
    const { privateKey } = await guestPair(env);
    const issuedAt = Math.floor(now() / 1000);
    const exp = issuedAt + GUEST_DAYS * 86_400;
    const jwt = await new SignJWT({})
        .setProtectedHeader({ alg: "EdDSA", kid: GUEST_KID })
        .setIssuer(GUEST_ISSUER)
        .setAudience(GUEST_ISSUER)
        .setSubject(playerId)
        .setIssuedAt(issuedAt)
        .setExpirationTime(exp)
        .sign(privateKey);
    return { jwt, exp };
}

const remoteSets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

/**
 * Neon's key set, fetched once per isolate and again for an unknown `kid`. With the stand-ins on,
 * a key set at the Worker's own `/fake/neon` path is answered in the isolate, so the verification
 * code is the same as in production without a request to itself.
 */
export function neonKeys(env: Env, base: string) {
    const standIns = readConfig(env).standIns;
    const key = `${standIns ? "stand-in" : "live"} ${base}`;
    let set = remoteSets.get(key);
    if (!set) {
        const url = new URL(`${base.replace(/\/$/, "")}/.well-known/jwks.json`);
        set = createRemoteJWKSet(url, {
            [customFetch]: (input, init) => {
                const target = new URL(String(input));
                if (standIns && target.pathname.startsWith("/fake/neon/")) {
                    return standInNeon(env, new Request(target, init));
                }
                return fetch(input, init);
            },
        });
        remoteSets.set(key, set);
    }
    return set;
}

/** The player behind a token, or null when it is missing, expired, forged or from elsewhere. */
export async function verifyToken(env: Env, token: string): Promise<Identity | null> {
    let issuer: unknown;
    try {
        issuer = decodeJwt(token).iss;
    } catch {
        return null;
    }
    const at = new Date(now());
    try {
        if (issuer === GUEST_ISSUER) {
            const { jwk } = await guestPair(env);
            const { payload } = await jwtVerify(token, createLocalJWKSet({ keys: [jwk] }), {
                algorithms: ["EdDSA"],
                issuer: GUEST_ISSUER,
                audience: GUEST_ISSUER,
                currentDate: at,
            });
            const claims = Claims.safeParse(payload);
            return claims.success ? { playerId: claims.data.sub, guest: true } : null;
        }
        const base = env.NEON_AUTH_BASE_URL?.trim();
        if (!base) return null;
        const origin = new URL(base).origin;
        const { payload } = await jwtVerify(token, neonKeys(env, base), {
            algorithms: ["EdDSA"],
            issuer: origin,
            audience: origin,
            currentDate: at,
        });
        const claims = Claims.safeParse(payload);
        if (!claims.success) return null;
        const email = typeof payload.email === "string" ? payload.email : null;
        return { playerId: claims.data.sub, guest: false, email };
    } catch {
        return null;
    }
}

/** The token on a request: the bearer header, or the subprotocol on a socket upgrade. */
export function tokenFrom(request: Request): string | null {
    const header = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
    if (header) return header;
    return bearerFromProtocols(request.headers.get("sec-websocket-protocol"));
}
