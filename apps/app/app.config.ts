import type { ExpoConfig } from "expo/config";

import { appId, PRODUCT, siteUrl } from "@rally/brand/product";
import { COLOR, FONT_FILES } from "@rally/brand/tokens";

// The bundle id, the Android package and the site's domain wait on the name check (open decision
// 9). Both come from one setting each, so changing them later is a config change.
const APP_ID = appId(process.env.RALLY_APP_ID);
const SITE = new URL(siteUrl(process.env.EXPO_PUBLIC_SITE_URL));

// A release never carries the local stand-ins and never talks to an API on this machine.
const profile = process.env.EAS_BUILD_PROFILE;
const storeBuild = profile === "production" || profile === "preview";
if (storeBuild) {
    if (process.env.EXPO_PUBLIC_FAKES_URL) {
        throw new Error(`EXPO_PUBLIC_FAKES_URL must not be set for the ${profile} build.`);
    }
    const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? "";
    if (!/^https:\/\//.test(apiUrl) || /localhost|127\.0\.0\.1|10\.0\.2\.2/.test(apiUrl)) {
        throw new Error(`EXPO_PUBLIC_API_URL must be the production API for the ${profile} build.`);
    }
}

// Embedded natively by the expo-font plugin. Each file is named by its PostScript name, which is
// the family name iOS looks up; Android uses the file name, so FONT works on both. The web loads
// the same files with useFonts in src/root.tsx.
const FONTS = FONT_FILES.map((name) => `./assets/fonts/${name}.ttf`);

function accessed(type: string, reason: string) {
    return { NSPrivacyAccessedAPIType: type, NSPrivacyAccessedAPITypeReasons: [reason] };
}

const config: ExpoConfig = {
    name: PRODUCT.name,
    slug: "rally",
    scheme: PRODUCT.scheme,
    version: "1.0.0",
    platforms: ["ios", "android", "web"],
    orientation: "portrait",
    icon: "./assets/icon.png",
    userInterfaceStyle: "light",
    backgroundColor: COLOR.white,
    runtimeVersion: { policy: "fingerprint" },
    ios: {
        bundleIdentifier: APP_ID,
        // Rendered from packages/brand by `pnpm brand`.
        icon: {
            light: "./assets/icon.png",
            dark: "./assets/icon-dark.png",
            tinted: "./assets/icon-tinted.png",
        },
        ...(process.env.APPLE_TEAM_ID ? { appleTeamId: process.env.APPLE_TEAM_ID } : {}),
        // Phones only: on an iPad the app runs in the iPhone frame.
        supportsTablet: false,
        associatedDomains: [`applinks:${SITE.host}`],
        config: { usesNonExemptEncryption: false },
        privacyManifests: {
            NSPrivacyAccessedAPITypes: [
                accessed("NSPrivacyAccessedAPICategoryUserDefaults", "CA92.1"),
                accessed("NSPrivacyAccessedAPICategoryFileTimestamp", "C617.1"),
                accessed("NSPrivacyAccessedAPICategorySystemBootTime", "35F9.1"),
            ],
            NSPrivacyTracking: false,
        },
    },
    android: {
        package: APP_ID,
        // Nothing draws over other apps.
        blockedPermissions: ["android.permission.SYSTEM_ALERT_WINDOW"],
        intentFilters: [
            {
                action: "VIEW",
                autoVerify: true,
                data: [
                    { scheme: "https", host: SITE.host, pathPrefix: "/auth" },
                    { scheme: "https", host: SITE.host, pathPrefix: "/r/" },
                    { scheme: "https", host: SITE.host, pathPrefix: "/u/" },
                    { scheme: "https", host: SITE.host, pathPrefix: "/d/" },
                ],
                category: ["BROWSABLE", "DEFAULT"],
            },
        ],
        adaptiveIcon: {
            foregroundImage: "./assets/adaptive-foreground.png",
            monochromeImage: "./assets/adaptive-monochrome.png",
            backgroundColor: COLOR.ink,
        },
    },
    web: {
        // The web player is served by the Worker under /play.
        output: "single",
        bundler: "metro",
        favicon: "./assets/favicon.png",
    },
    plugins: [
        "expo-router",
        [
            "expo-build-properties",
            { ios: { deploymentTarget: "26.0" }, android: { minSdkVersion: 29 } },
        ],
        ["expo-font", { fonts: FONTS }],
        [
            "expo-splash-screen",
            { backgroundColor: COLOR.white, image: "./assets/splash.png", imageWidth: 120 },
        ],
        // Nothing uses Face ID, so its permission string isn't added.
        ["expo-secure-store", { faceIDPermission: false }],
        "expo-localization",
        "expo-web-browser",
        ["expo-notifications", { color: COLOR.signal }],
        // Sounds only play; nothing records.
        ["expo-audio", { microphonePermission: false, recordAudioAndroid: false }],
        [
            "expo-camera",
            {
                cameraPermission: "Rally uses the camera to scan a friend's profile code.",
                microphonePermission: false,
                recordAudioAndroid: false,
            },
        ],
        // Uploads source maps and debug symbols to Sentry from EAS builds, which have
        // SENTRY_AUTH_TOKEN as a secret. Local builds don't set SENTRY_ORG and upload nothing.
        ...(process.env.SENTRY_ORG && process.env.SENTRY_PROJECT
            ? [
                  [
                      "@sentry/react-native/expo",
                      {
                          organization: process.env.SENTRY_ORG,
                          project: process.env.SENTRY_PROJECT,
                      },
                  ] as [string, Record<string, string>],
              ]
            : []),
    ],
    experiments: { typedRoutes: true, baseUrl: "/play" },
    // Crash reports are tagged with the build they came from.
    extra: { environment: profile ?? "development" },
};

export default config;
