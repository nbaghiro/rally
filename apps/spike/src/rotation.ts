// Checks jose's EdDSA verification against a remote JWKS through a key rotation, the way the Worker
// will verify Neon's JWTs: a key set fetched once, refetched when a token names an unknown `kid`.
// The JWKS is served from memory through jose's customFetch, so the check needs no network and runs
// the same in workerd and on Node.
import {
    createRemoteJWKSet,
    customFetch,
    exportJWK,
    generateKeyPair,
    jwtVerify,
    SignJWT,
    type JWK,
} from "jose";

export type Step = { name: string; ok: boolean; expected: boolean; fetches: number; ms: number };

export type Rotation = { passed: boolean; steps: Step[]; verifyMs: number };

const ISSUER = "https://auth.stand-in.rally";

async function keyPair(kid: string) {
    const { privateKey, publicKey } = await generateKeyPair("EdDSA", {
        crv: "Ed25519",
        extractable: true,
    });
    const jwk: JWK = { ...(await exportJWK(publicKey)), kid, alg: "EdDSA", use: "sig" };
    return { kid, privateKey, jwk };
}

type Pair = Awaited<ReturnType<typeof keyPair>>;

function sign(pair: Pair, options: { issuer?: string; expires?: string } = {}) {
    return new SignJWT({})
        .setProtectedHeader({ alg: "EdDSA", kid: pair.kid })
        .setIssuer(options.issuer ?? ISSUER)
        .setAudience(ISSUER)
        .setSubject("player-1")
        .setIssuedAt()
        .setExpirationTime(options.expires ?? "15m")
        .sign(pair.privateKey);
}

export async function rotationCheck(): Promise<Rotation> {
    const first = await keyPair("key-1");
    const second = await keyPair("key-2");
    let published: JWK[] = [first.jwk];
    let fetches = 0;
    // cooldownDuration 0 lets a refetch happen right away; production keeps jose's 30 s default,
    // which bounds how often an unknown kid can make the Worker fetch the set.
    const jwks = createRemoteJWKSet(new URL(`${ISSUER}/.well-known/jwks.json`), {
        cooldownDuration: 0,
        cacheMaxAge: 10 * 60 * 1000,
        [customFetch]: async () => {
            fetches += 1;
            return Response.json({ keys: published });
        },
    });
    const steps: Step[] = [];
    const attempt = async (name: string, token: string, expected: boolean) => {
        const before = fetches;
        const started = performance.now();
        let ok = true;
        try {
            await jwtVerify(token, jwks, {
                algorithms: ["EdDSA"],
                issuer: ISSUER,
                audience: ISSUER,
            });
        } catch {
            ok = false;
        }
        const ms = performance.now() - started;
        steps.push({ name, ok, expected, fetches: fetches - before, ms });
    };

    await attempt("first key, first use fetches the set", await sign(first), true);
    await attempt("first key again comes from the cache", await sign(first), true);
    await attempt("wrong issuer is refused", await sign(first, { issuer: "https://x" }), false);
    await attempt("expired token is refused", await sign(first, { expires: "-1m" }), false);
    published = [second.jwk, first.jwk];
    await attempt("rotated key: unknown kid refetches the set", await sign(second), true);
    await attempt("old key still verifies during the overlap", await sign(first), true);
    published = [second.jwk];
    await attempt("old key after removal, still cached", await sign(first), true);
    const stranger = await keyPair("key-3");
    await attempt("unpublished key is refused after one refetch", await sign(stranger), false);
    await attempt("old key after that refetch is refused", await sign(first), false);

    const token = await sign(second);
    const started = performance.now();
    const rounds = 200;
    for (let index = 0; index < rounds; index += 1) {
        await jwtVerify(token, jwks, { algorithms: ["EdDSA"], issuer: ISSUER, audience: ISSUER });
    }
    const verifyMs = (performance.now() - started) / rounds;
    return { passed: steps.every((step) => step.ok === step.expected), steps, verifyMs };
}
