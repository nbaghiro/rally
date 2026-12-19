// Device integrity verdicts for `devices.integrity`: Apple's App Attest on iOS and Google's Play
// Integrity on Android, checked once when an install registers. The Worker stores only the
// verdict. With the stand-ins on, every attestation gets the same fixed verdict, so no device or
// vendor is needed locally.
import { importPKCS8, SignJWT } from "jose";

import type { DeviceRegister } from "@rally/contract/devices";
import { appId } from "@rally/brand/product";

import { now } from "./clock.ts";
import { readConfig } from "./config.ts";
import type { Env } from "./env.ts";

export type Verdict = "passed" | "failed" | "unavailable";

export type Evidence = NonNullable<DeviceRegister["integrity"]>;

/** What the stand-in says about every device. */
export const STAND_IN_VERDICT: Verdict = "passed";

/** How old a Play Integrity token may be when it reaches us. */
const PLAY_TOKEN_MS = 10 * 60 * 1000;

const APPLE_ROOT_PEM = `MIICITCCAaegAwIBAgIQC/O+DvHN0uD7jG5yH2IXmDAKBggqhkjOPQQDAzBSMSYw
JAYDVQQDDB1BcHBsZSBBcHAgQXR0ZXN0YXRpb24gUm9vdCBDQTETMBEGA1UECgwK
QXBwbGUgSW5jLjETMBEGA1UECAwKQ2FsaWZvcm5pYTAeFw0yMDAzMTgxODMyNTNa
Fw00NTAzMTUwMDAwMDBaMFIxJjAkBgNVBAMMHUFwcGxlIEFwcCBBdHRlc3RhdGlv
biBSb290IENBMRMwEQYDVQQKDApBcHBsZSBJbmMuMRMwEQYDVQQIDApDYWxpZm9y
bmlhMHYwEAYHKoZIzj0CAQYFK4EEACIDYgAERTHhmLW07ATaFQIEVwTtT4dyctdh
NbJhFs/Ii2FdCgAHGbpphY3+d8qjuDngIN3WVhQUBHAoMeQ/cLiP1sOUtgjqK9au
Yen1mMEvRq9Sk3Jm5X8U62H+xTD3FE9TgS41o0IwQDAPBgNVHRMBAf8EBTADAQH/
MB0GA1UdDgQWBBSskRBTM72+aEH/pwyp5frq5eWKoTAOBgNVHQ8BAf8EBAMCAQYw
CgYIKoZIzj0EAwMDaAAwZQIwQgFGnByvsiVbpTKwSga0kP0e8EeDS4+sQmTvb7vn
53O5+FRXgeLhpJ06ysC5PrOyAjEAp5U4xDgEgllF7En3VcE3iexZZtKeYnpqtijV
oyFraWVIyd/dganmrduC1bmTBGwD`;

/** The verdict for a registration's evidence. `challenge` is the one we issued, for App Attest. */
export async function verdictFor(
    env: Env,
    evidence: Evidence,
    challenge: string | null,
): Promise<Verdict> {
    if (readConfig(env).standIns) return STAND_IN_VERDICT;
    try {
        if (evidence.kind === "app-attest") {
            if (!challenge) return "failed";
            return (await verifyAppAttest(env, evidence, challenge)) ? "passed" : "failed";
        }
        return await verifyPlayIntegrity(env, evidence.token);
    } catch {
        return "unavailable";
    }
}

// Bytes

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
    const plain = atob(text.replace(/-/g, "+").replace(/_/g, "/").replace(/\s+/g, ""));
    return Uint8Array.from(plain, (c) => c.charCodeAt(0));
}

function equal(a: Uint8Array, b: Uint8Array): boolean {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
    return diff === 0;
}

async function sha256(...parts: Uint8Array[]): Promise<Uint8Array<ArrayBuffer>> {
    const joined = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const part of parts) {
        joined.set(part, at);
        at += part.length;
    }
    return new Uint8Array(await crypto.subtle.digest("SHA-256", joined));
}

// CBOR, as much as an attestation object needs

type Cbor = number | string | Uint8Array | Cbor[] | Map<Cbor, Cbor> | boolean | null;

export function decodeCbor(bytes: Uint8Array): Cbor {
    let at = 0;
    const length = (info: number): number => {
        if (info < 24) return info;
        const size = [1, 2, 4, 8][info - 24];
        if (size === undefined) throw new Error("Unsupported CBOR length.");
        let value = 0;
        for (let i = 0; i < size; i++) value = value * 256 + (bytes[at++] ?? 0);
        return value;
    };
    const item = (): Cbor => {
        const head = bytes[at++];
        if (head === undefined) throw new Error("CBOR ended early.");
        const major = head >> 5;
        const info = head & 31;
        if (major === 7) {
            if (info === 20) return false;
            if (info === 21) return true;
            if (info === 22) return null;
            throw new Error("Unsupported CBOR value.");
        }
        const n = length(info);
        if (major === 0) return n;
        if (major === 1) return -1 - n;
        if (major === 2 || major === 3) {
            const slice = bytes.slice(at, at + n);
            at += n;
            return major === 2 ? slice : new TextDecoder().decode(slice);
        }
        if (major === 4) return Array.from({ length: n }, () => item());
        if (major === 5) {
            const map = new Map<Cbor, Cbor>();
            for (let i = 0; i < n; i++) map.set(item(), item());
            return map;
        }
        throw new Error("Unsupported CBOR type.");
    };
    return item();
}

// DER, as much as an X.509 certificate needs

type Node = { tag: number; start: number; body: number; end: number };

function node(bytes: Uint8Array, start: number): Node {
    const tag = bytes[start] ?? 0;
    let at = start + 1;
    let len = bytes[at++] ?? 0;
    if (len & 0x80) {
        const count = len & 0x7f;
        len = 0;
        for (let i = 0; i < count; i++) len = len * 256 + (bytes[at++] ?? 0);
    }
    return { tag, start, body: at, end: at + len };
}

function children(bytes: Uint8Array, parent: Node): Node[] {
    const out: Node[] = [];
    for (let at = parent.body; at < parent.end;) {
        const child = node(bytes, at);
        out.push(child);
        at = child.end;
    }
    return out;
}

function oid(bytes: Uint8Array, n: Node): string {
    const body = bytes.slice(n.body, n.end);
    const first = body[0] ?? 0;
    const parts = [Math.floor(first / 40), first % 40];
    let value = 0;
    for (const byte of body.slice(1)) {
        value = value * 128 + (byte & 0x7f);
        if (!(byte & 0x80)) {
            parts.push(value);
            value = 0;
        }
    }
    return parts.join(".");
}

type Certificate = {
    tbs: Uint8Array<ArrayBuffer>;
    signatureHash: "SHA-256" | "SHA-384";
    signature: Uint8Array;
    spki: Uint8Array<ArrayBuffer>;
    curve: "P-256" | "P-384";
    publicKey: Uint8Array;
    notBefore: number;
    notAfter: number;
    extensions: Map<string, Uint8Array>;
};

function derTime(bytes: Uint8Array, n: Node): number {
    const text = new TextDecoder().decode(bytes.slice(n.body, n.end));
    const full = n.tag === 0x17 ? `${Number(text.slice(0, 2)) < 50 ? "20" : "19"}${text}` : text;
    const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/.exec(full);
    if (!m) throw new Error("Unexpected certificate time.");
    return Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!);
}

export function parseCertificate(bytes: Uint8Array): Certificate {
    const [tbsNode, algNode, sigNode] = children(bytes, node(bytes, 0));
    if (!tbsNode || !algNode || !sigNode) throw new Error("Not a certificate.");
    const fields = children(bytes, tbsNode);
    const offset = fields[0]?.tag === 0xa0 ? 1 : 0;
    const validity = fields[offset + 3];
    const spkiNode = fields[offset + 5];
    if (!validity || !spkiNode) throw new Error("Certificate fields missing.");
    const [from, until] = children(bytes, validity);
    const [spkiAlg, spkiKey] = children(bytes, spkiNode);
    if (!from || !until || !spkiAlg || !spkiKey) throw new Error("Certificate key missing.");
    const curveOid = oid(bytes, children(bytes, spkiAlg)[1] ?? spkiAlg);
    const algOid = oid(bytes, children(bytes, algNode)[0] ?? algNode);
    const extensions = new Map<string, Uint8Array>();
    const extWrap = fields.find((f) => f.tag === 0xa3);
    if (extWrap) {
        const list = children(bytes, extWrap)[0];
        for (const ext of list ? children(bytes, list) : []) {
            const parts = children(bytes, ext);
            const id = parts[0];
            const value = parts[parts.length - 1];
            if (id && value) extensions.set(oid(bytes, id), bytes.slice(value.body, value.end));
        }
    }
    return {
        tbs: bytes.slice(tbsNode.start, tbsNode.end),
        signatureHash: algOid === "1.2.840.10045.4.3.3" ? "SHA-384" : "SHA-256",
        signature: bytes.slice(sigNode.body + 1, sigNode.end),
        spki: bytes.slice(spkiNode.start, spkiNode.end),
        curve: curveOid === "1.3.132.0.34" ? "P-384" : "P-256",
        publicKey: bytes.slice(spkiKey.body + 1, spkiKey.end),
        notBefore: derTime(bytes, from),
        notAfter: derTime(bytes, until),
        extensions,
    };
}

/** An ECDSA signature from DER (`SEQUENCE { r, s }`) to the fixed-width form WebCrypto takes. */
function rawSignature(der: Uint8Array, size: number): Uint8Array<ArrayBuffer> {
    const parts = children(der, node(der, 0));
    const out = new Uint8Array(size * 2);
    parts.slice(0, 2).forEach((part, i) => {
        let value = der.slice(part.body, part.end);
        while (value.length > size && value[0] === 0) value = value.slice(1);
        out.set(value, i * size + (size - value.length));
    });
    return out;
}

async function signedBy(child: Certificate, issuer: Certificate, at: number): Promise<boolean> {
    if (at < child.notBefore || at > child.notAfter) return false;
    const key = await crypto.subtle.importKey(
        "spki",
        issuer.spki,
        { name: "ECDSA", namedCurve: issuer.curve },
        false,
        ["verify"],
    );
    return crypto.subtle.verify(
        { name: "ECDSA", hash: child.signatureHash },
        key,
        rawSignature(child.signature, issuer.curve === "P-384" ? 48 : 32),
        child.tbs,
    );
}

/** The nonce Apple puts in the credential certificate, under 1.2.840.113635.100.8.2. */
function attestedNonce(cert: Certificate): Uint8Array | null {
    const value = cert.extensions.get("1.2.840.113635.100.8.2");
    if (!value) return null;
    const outer = node(value, 0);
    const tagged = children(value, outer)[0];
    const octets = tagged ? children(value, tagged)[0] : undefined;
    return octets ? value.slice(octets.body, octets.end) : null;
}

/**
 * Apple's App Attest attestation, checked as Apple's "Validating apps that connect to your
 * server" describes: the certificate chain to Apple's App Attestation root, the nonce over the
 * authenticator data and our challenge, the key id, the app id hash, a zero counter, the
 * environment and the credential id.
 */
export async function verifyAppAttest(
    env: Env,
    evidence: Extract<Evidence, { kind: "app-attest" }>,
    challenge: string,
): Promise<boolean> {
    if (evidence.challenge !== challenge) return false;
    const team = env.APPLE_TEAM_ID?.trim();
    if (!team) throw new Error("APPLE_TEAM_ID is needed for App Attest.");
    const object = decodeCbor(fromBase64(evidence.attestation));
    if (!(object instanceof Map) || object.get("fmt") !== "apple-appattest") return false;
    const statement = object.get("attStmt");
    const authData = object.get("authData");
    if (!(statement instanceof Map) || !(authData instanceof Uint8Array)) return false;
    const chain = statement.get("x5c");
    if (!Array.isArray(chain) || chain.length < 2) return false;
    const [leafBytes, intermediateBytes] = chain;
    if (!(leafBytes instanceof Uint8Array) || !(intermediateBytes instanceof Uint8Array)) {
        return false;
    }
    const leaf = parseCertificate(leafBytes);
    const intermediate = parseCertificate(intermediateBytes);
    const root = parseCertificate(fromBase64(APPLE_ROOT_PEM));
    const at = now();
    if (!(await signedBy(leaf, intermediate, at)) || !(await signedBy(intermediate, root, at))) {
        return false;
    }
    const clientDataHash = await sha256(new TextEncoder().encode(challenge));
    const nonce = attestedNonce(leaf);
    if (!nonce || !equal(nonce, await sha256(authData, clientDataHash))) return false;
    const keyId = fromBase64(evidence.keyId);
    if (!equal(await sha256(leaf.publicKey), keyId)) return false;
    const appIdHash = await sha256(new TextEncoder().encode(`${team}.${appId(env.RALLY_APP_ID)}`));
    if (!equal(authData.slice(0, 32), appIdHash)) return false;
    const counter = authData.slice(33, 37).reduce((n, b) => n * 256 + b, 0);
    if (counter !== 0) return false;
    const aaguid = new TextDecoder().decode(authData.slice(37, 53)).replace(/\0+$/, "");
    const expected =
        env.APP_ATTEST_ENVIRONMENT === "development" ? "appattestdevelop" : "appattest";
    if (aaguid !== expected) return false;
    const idLength = ((authData[53] ?? 0) << 8) | (authData[54] ?? 0);
    return equal(authData.slice(55, 55 + idLength), keyId);
}

/** A Google access token for the Play Integrity API, from the service account's key. */
async function googleToken(env: Env): Promise<string> {
    const email = env.PLAY_INTEGRITY_CLIENT_EMAIL?.trim();
    const pem = env.PLAY_INTEGRITY_PRIVATE_KEY?.trim();
    if (!email || !pem) throw new Error("The Play Integrity service account isn't set.");
    const key = await importPKCS8(pem.replace(/\\n/g, "\n"), "RS256");
    const issued = Math.floor(now() / 1000);
    const assertion = await new SignJWT({ scope: "https://www.googleapis.com/auth/playintegrity" })
        .setProtectedHeader({ alg: "RS256" })
        .setIssuer(email)
        .setAudience("https://oauth2.googleapis.com/token")
        .setIssuedAt(issued)
        .setExpirationTime(issued + 600)
        .sign(key);
    const response = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
            assertion,
        }),
    });
    const body = (await response.json().catch(() => ({}))) as { access_token?: string };
    if (!response.ok || !body.access_token) throw new Error("No Google access token.");
    return body.access_token;
}

type PlayPayload = {
    requestDetails?: { requestPackageName?: string; timestampMillis?: string };
    appIntegrity?: { appRecognitionVerdict?: string };
    deviceIntegrity?: { deviceRecognitionVerdict?: string[] };
};

/** Whether a decoded Play Integrity payload is for this app, recent, and from a sound device. */
export function playVerdict(payload: PlayPayload, packageName: string, at: number): Verdict {
    const details = payload.requestDetails;
    if (details?.requestPackageName !== packageName) return "failed";
    const issued = Number(details.timestampMillis ?? 0);
    if (!issued || Math.abs(at - issued) > PLAY_TOKEN_MS) return "failed";
    if (payload.appIntegrity?.appRecognitionVerdict !== "PLAY_RECOGNIZED") return "failed";
    const device = payload.deviceIntegrity?.deviceRecognitionVerdict ?? [];
    return device.includes("MEETS_DEVICE_INTEGRITY") ? "passed" : "failed";
}

/** Google decodes the token server side; the verdict is read from its answer. */
export async function verifyPlayIntegrity(env: Env, token: string): Promise<Verdict> {
    const packageName = appId(env.RALLY_APP_ID);
    const response = await fetch(
        `https://playintegrity.googleapis.com/v1/${packageName}:decodeIntegrityToken`,
        {
            method: "POST",
            headers: {
                "content-type": "application/json",
                authorization: `Bearer ${await googleToken(env)}`,
            },
            body: JSON.stringify({ integrity_token: token }),
        },
    );
    if (!response.ok) return response.status >= 500 ? "unavailable" : "failed";
    const body = (await response.json()) as { tokenPayloadExternal?: PlayPayload };
    return playVerdict(body.tokenPayloadExternal ?? {}, packageName, now());
}
