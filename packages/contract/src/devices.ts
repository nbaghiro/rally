import { z } from "zod";

import { Platform } from "./primitives.ts";

/**
 * `PUT /v1/devices/:id`: called on launch and when the push token changes. The integrity
 * evidence is checked by the Worker, which stores only its verdict.
 */
export const DeviceRegister = z.object({
    platform: Platform,
    version: z.string().min(1).max(32),
    pushToken: z.string().min(1).max(256).nullable(),
    integrity: z
        .discriminatedUnion("kind", [
            z.object({
                kind: z.literal("app-attest"),
                keyId: z.string().min(1).max(256),
                attestation: z.string().min(1).max(16_384),
                challenge: z.string().min(1).max(256),
            }),
            z.object({
                kind: z.literal("play-integrity"),
                token: z.string().min(1).max(16_384),
            }),
        ])
        .nullable(),
});
export type DeviceRegister = z.infer<typeof DeviceRegister>;

export const IntegrityVerdict = z.enum(["passed", "failed", "unavailable"]);

export const DeviceReply = z.object({ integrity: IntegrityVerdict.nullable() });

/** `POST /v1/devices/challenge`: a one-time challenge for App Attest. */
export const AttestChallenge = z.object({ challenge: z.string().min(16).max(256) });
