import { describe, expect, it } from "vitest";

import { env } from "./client.workerd.ts";
import { decodeCbor, parseCertificate, playVerdict, verifyAppAttest } from "./integrity.ts";

const ROOT = `MIICITCCAaegAwIBAgIQC/O+DvHN0uD7jG5yH2IXmDAKBggqhkjOPQQDAzBSMSYwJAYDVQQDDB1BcHBsZSBBcHAgQXR0ZXN0YXRpb24gUm9vdCBDQTETMBEGA1UECgwKQXBwbGUgSW5jLjETMBEGA1UECAwKQ2FsaWZvcm5pYTAeFw0yMDAzMTgxODMyNTNaFw00NTAzMTUwMDAwMDBaMFIxJjAkBgNVBAMMHUFwcGxlIEFwcCBBdHRlc3RhdGlvbiBSb290IENBMRMwEQYDVQQKDApBcHBsZSBJbmMuMRMwEQYDVQQIDApDYWxpZm9ybmlhMHYwEAYHKoZIzj0CAQYFK4EEACIDYgAERTHhmLW07ATaFQIEVwTtT4dyctdhNbJhFs/Ii2FdCgAHGbpphY3+d8qjuDngIN3WVhQUBHAoMeQ/cLiP1sOUtgjqK9auYen1mMEvRq9Sk3Jm5X8U62H+xTD3FE9TgS41o0IwQDAPBgNVHRMBAf8EBTADAQH/MB0GA1UdDgQWBBSskRBTM72+aEH/pwyp5frq5eWKoTAOBgNVHQ8BAf8EBAMCAQYwCgYIKoZIzj0EAwMDaAAwZQIwQgFGnByvsiVbpTKwSga0kP0e8EeDS4+sQmTvb7vn53O5+FRXgeLhpJ06ysC5PrOyAjEAp5U4xDgEgllF7En3VcE3iexZZtKeYnpqtijVoyFraWVIyd/dganmrduC1bmTBGwD`;

describe("App Attest", () => {
    it("reads Apple's App Attestation root certificate", async () => {
        const root = parseCertificate(Uint8Array.from(atob(ROOT), (c) => c.charCodeAt(0)));
        expect(root.curve).toBe("P-384");
        expect(root.signatureHash).toBe("SHA-384");
        expect(new Date(root.notAfter).toISOString()).toBe("2045-03-15T00:00:00.000Z");
        const key = await crypto.subtle.importKey(
            "spki",
            root.spki,
            { name: "ECDSA", namedCurve: "P-384" },
            false,
            ["verify"],
        );
        expect(key.type).toBe("public");
    });

    it("decodes the CBOR an attestation object uses", () => {
        // {"fmt": "none", "n": [1, -2], "b": h'0102', "t": true}
        const bytes = new Uint8Array([
            0xa4, 0x63, 0x66, 0x6d, 0x74, 0x64, 0x6e, 0x6f, 0x6e, 0x65, 0x61, 0x6e, 0x82, 0x01,
            0x21, 0x61, 0x62, 0x42, 0x01, 0x02, 0x61, 0x74, 0xf5,
        ]);
        const decoded = decodeCbor(bytes) as Map<string, unknown>;
        expect(decoded.get("fmt")).toBe("none");
        expect(decoded.get("n")).toEqual([1, -2]);
        expect(decoded.get("b")).toEqual(new Uint8Array([1, 2]));
        expect(decoded.get("t")).toBe(true);
    });

    it("fails an attestation that isn't Apple's, or a challenge we didn't issue", async () => {
        const live = { ...env, APPLE_TEAM_ID: "TEAMID1234" };
        // {"fmt": "none"}
        const evidence = {
            kind: "app-attest" as const,
            keyId: "a2V5",
            attestation: "oWNmbXRkbm9uZQ==",
            challenge: "issued",
        };
        expect(await verifyAppAttest(live, evidence, "another")).toBe(false);
        expect(await verifyAppAttest(live, evidence, "issued")).toBe(false);
    });
});

describe("Play Integrity", () => {
    const at = Date.parse("2026-12-18T12:00:00Z");
    const good = {
        requestDetails: { requestPackageName: "app.rally.duels", timestampMillis: String(at) },
        appIntegrity: { appRecognitionVerdict: "PLAY_RECOGNIZED" },
        deviceIntegrity: { deviceRecognitionVerdict: ["MEETS_DEVICE_INTEGRITY"] },
    };

    it("passes a recent token for this app on a sound device", () => {
        expect(playVerdict(good, "app.rally.duels", at + 60_000)).toBe("passed");
    });

    it("fails another app, an old token, an unrecognised app or a weak device", () => {
        expect(playVerdict(good, "com.example.other", at)).toBe("failed");
        expect(playVerdict(good, "app.rally.duels", at + 11 * 60_000)).toBe("failed");
        const sideloaded = {
            ...good,
            appIntegrity: { appRecognitionVerdict: "UNRECOGNIZED_VERSION" },
        };
        expect(playVerdict(sideloaded, "app.rally.duels", at)).toBe("failed");
        const weak = { ...good, deviceIntegrity: { deviceRecognitionVerdict: [] } };
        expect(playVerdict(weak, "app.rally.duels", at)).toBe("failed");
    });
});
