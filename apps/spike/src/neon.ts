// A local stand-in for the Neon Auth endpoints the spikes call, shaped like Neon's Better Auth API:
// email codes (any address, code 000000), Apple sign-in with an idToken, get-session returning
// the session and a 15-minute EdDSA JWT in `set-auth-jwt`, sign-out, delete-user and the JWKS. State lives in memory
// for the life of the isolate. It is served only when SPIKE_ENV is local.
import { decodeJwt, exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";

export const SESSION_COOKIE = "__Secure-neon-auth.session_token";
export const STAND_IN_CODE = "000000";
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const JWT_SECONDS = 15 * 60;

type User = { id: string; email: string; name: string; emailVerified: boolean; createdAt: string };
type Session = { id: string; token: string; userId: string; createdAt: string; expiresAt: string };

const users = new Map<string, User>();
const sessions = new Map<string, Session>();
let signing: Promise<{ privateKey: CryptoKey; jwk: JWK }> | null = null;

function key() {
    signing ??= generateKeyPair("EdDSA", { crv: "Ed25519", extractable: true }).then(
        async ({ privateKey, publicKey }) => ({
            privateKey,
            jwk: { ...(await exportJWK(publicKey)), kid: "stand-in-1", alg: "EdDSA", use: "sig" },
        }),
    );
    return signing;
}

function userFor(email: string): { user: User; created: boolean } {
    const known = users.get(email);
    if (known) return { user: known, created: false };
    const user = {
        id: crypto.randomUUID(),
        email,
        name: email.split("@")[0] ?? email,
        emailVerified: true,
        createdAt: new Date().toISOString(),
    };
    users.set(email, user);
    return { user, created: true };
}

function open(user: User, created: boolean): Response {
    const now = Date.now();
    const session = {
        id: crypto.randomUUID(),
        token: crypto.randomUUID().replaceAll("-", ""),
        userId: user.id,
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + SESSION_SECONDS * 1000).toISOString(),
    };
    sessions.set(session.token, session);
    const headers = new Headers({ "content-type": "application/json" });
    headers.append(
        "set-cookie",
        `${SESSION_COOKIE}=${session.token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_SECONDS}`,
    );
    return new Response(JSON.stringify({ redirect: false, token: session.token, user, created }), {
        headers,
    });
}

function tokenFrom(request: Request): string | null {
    const bearer = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
    if (bearer) return bearer;
    const cookie = request.headers.get("cookie") ?? "";
    for (const part of cookie.split(/;\s*/)) {
        const [name, ...rest] = part.split("=");
        if (name === SESSION_COOKIE) return decodeURIComponent(rest.join("="));
    }
    return null;
}

const fail = (status: number, code: string, message: string) =>
    Response.json({ code, message }, { status });

/** Answers a request whose path is relative to the stand-in's base, such as `/get-session`. */
export async function neonStandIn(request: Request, path: string, base: URL): Promise<Response> {
    const origin = base.origin;
    if (path === "/.well-known/jwks.json") return Response.json({ keys: [(await key()).jwk] });
    if (path === "/email-otp/send-verification-otp" && request.method === "POST") {
        return Response.json({ success: true });
    }
    if (path === "/sign-in/email-otp" && request.method === "POST") {
        const body = (await request.json()) as { email?: string; otp?: string };
        if (!body.email) return fail(400, "INVALID_EMAIL", "Email is required.");
        if (body.otp !== STAND_IN_CODE) return fail(400, "INVALID_OTP", "Invalid OTP.");
        const { user, created } = userFor(body.email.toLowerCase());
        return open(user, created);
    }
    if (path === "/sign-in/social" && request.method === "POST") {
        const body = (await request.json()) as {
            provider?: string;
            idToken?: { token?: string };
        };
        if (body.provider !== "apple" || !body.idToken?.token) {
            return fail(400, "PROVIDER_NOT_FOUND", "Only Apple with an idToken is stood in.");
        }
        const claims = decodeJwt(body.idToken.token);
        if (claims.iss !== "https://appleid.apple.com" || typeof claims.email !== "string") {
            return fail(401, "INVALID_TOKEN", "Invalid id token.");
        }
        const { user, created } = userFor(claims.email.toLowerCase());
        return open(user, created);
    }
    if ((path === "/sign-out" || path === "/delete-user") && request.method === "POST") {
        const token = tokenFrom(request);
        const session = token ? sessions.get(token) : undefined;
        if (!session || !token) return fail(401, "UNAUTHORIZED", "No session.");
        sessions.delete(token);
        if (path === "/delete-user") {
            for (const [email, user] of users) if (user.id === session.userId) users.delete(email);
        }
        return Response.json({ success: true });
    }
    if (path === "/get-session" && request.method === "GET") {
        const token = tokenFrom(request);
        const session = token ? sessions.get(token) : undefined;
        if (!session || Date.parse(session.expiresAt) < Date.now()) return Response.json(null);
        const user = [...users.values()].find((known) => known.id === session.userId);
        if (!user) return Response.json(null);
        const { privateKey } = await key();
        const jwt = await new SignJWT({ email: user.email })
            .setProtectedHeader({ alg: "EdDSA", kid: "stand-in-1" })
            .setIssuer(origin)
            .setAudience(origin)
            .setSubject(user.id)
            .setIssuedAt()
            .setExpirationTime(`${JWT_SECONDS}s`)
            .sign(privateKey);
        return Response.json({ session, user }, { headers: { "set-auth-jwt": jwt } });
    }
    return fail(404, "NOT_FOUND", "No such stand-in route.");
}
