import * as AppIntegrity from "@expo/app-integrity";
import { CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import { Platform } from "react-native";

import type { DeviceRegister } from "@rally/contract/devices";

import { api, credentials } from "./api.ts";
import { appVersion, installId, KEY, platform, read, write } from "./device.ts";

/**
 * Registers this install with the Worker (`PUT /v1/devices/:id`) with its push token and, once,
 * evidence that it is an unmodified Rally build: an App Attest attestation on iPhone, a Play
 * Integrity token on Android. The Worker checks the evidence and keeps only its verdict on
 * `devices`, which the fair-play score weighs (plan.md "Anti-cheat hooks"). The web player has
 * no attestation. Simulators and emulators can't attest, and a missing verdict is not a failure.
 *
 * Play Integrity needs the Google Cloud project number in `EXPO_PUBLIC_PLAY_CLOUD_PROJECT`; without
 * it Android registers with no evidence.
 */

type Evidence = DeviceRegister["integrity"];

async function appAttest(): Promise<Evidence> {
    if (!AppIntegrity.isSupported) return null;
    let keyId = await read(KEY.attestKey);
    if (!keyId) {
        keyId = await AppIntegrity.generateKeyAsync();
        await write(KEY.attestKey, keyId);
    }
    const { challenge } = await api("POST /v1/devices/challenge", { body: {} });
    const attestation = await AppIntegrity.attestKeyAsync(keyId, challenge);
    return { kind: "app-attest", keyId, attestation, challenge };
}

async function playIntegrity(): Promise<Evidence> {
    const project = process.env.EXPO_PUBLIC_PLAY_CLOUD_PROJECT?.trim();
    if (!project) return null;
    await AppIntegrity.prepareIntegrityTokenProviderAsync(project);
    const hash = await digestStringAsync(CryptoDigestAlgorithm.SHA256, await installId());
    return { kind: "play-integrity", token: await AppIntegrity.requestIntegrityCheckAsync(hash) };
}

/** Evidence for this install, or null where there is none to give. */
export async function integrityEvidence(): Promise<Evidence> {
    try {
        if (Platform.OS === "ios") return await appAttest();
        if (Platform.OS === "android") return await playIntegrity();
    } catch {
        // The device couldn't attest just now; the next launch tries again.
    }
    return null;
}

/**
 * Tells the Worker about this install, with the stored push token unless another is given.
 * Attestation runs until the Worker has a verdict, so a device attests once rather than on every
 * launch.
 */
export async function registerDevice(token?: string | null): Promise<void> {
    if (credentials() === null) return;
    const pushToken = token === undefined ? await read(KEY.pushToken) : token;
    const id = await installId();
    const attested = (await read(KEY.attested)) === "1";
    const integrity = attested ? null : await integrityEvidence();
    const reply = await api("PUT /v1/devices/:id", {
        params: { id },
        body: { platform, version: appVersion(), pushToken, integrity },
    });
    if (reply.integrity === "passed" || reply.integrity === "failed") {
        await write(KEY.attested, "1");
    }
}
