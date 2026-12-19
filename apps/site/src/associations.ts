/**
 * The Universal Links and App Links files, so a sign-in, room, profile or daily link on the site
 * opens the app when it's installed. The paths match the app's associated domain and Android
 * intent filters in apps/app/app.config.ts. Apple needs the team id and Android the SHA-256
 * fingerprints of the signing certificates (the upload key and Play's app signing key). Until
 * they are set the files list no app, and the links open in the browser.
 */
import { APP_ID, setting } from "./links.ts";

export const APP_PATHS = [
    { path: "/auth", comment: "Sign-in links" },
    { path: "/auth/*", comment: "Sign-in links" },
    { path: "/r/*", comment: "Room invites" },
    { path: "/u/*", comment: "Player profiles" },
    { path: "/d/*", comment: "Shared dailies" },
] as const;

export function appleAppSiteAssociation(teamId: string | null, bundleId: string = APP_ID) {
    const valid = teamId && /^[A-Z0-9]{10}$/.test(teamId) ? teamId : null;
    return {
        applinks: {
            details: valid
                ? [
                      {
                          appIDs: [`${valid}.${bundleId}`],
                          components: APP_PATHS.map(({ path, comment }) => ({
                              "/": path,
                              comment,
                          })),
                      },
                  ]
                : [],
        },
    };
}

/** Fingerprints as one comma-separated setting, in the colon form the Play Console shows. */
export function fingerprints(value: string | null): string[] {
    return (value ?? "")
        .split(",")
        .map((item) => item.trim().toUpperCase())
        .filter((item) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(item));
}

export function assetLinks(certificates: readonly string[], packageName: string = APP_ID) {
    return certificates.length > 0
        ? [
              {
                  relation: ["delegate_permission/common.handle_all_urls"],
                  target: {
                      namespace: "android_app",
                      package_name: packageName,
                      sha256_cert_fingerprints: [...certificates],
                  },
              },
          ]
        : [];
}

export const APPLE_TEAM_ID = setting(process.env.APPLE_TEAM_ID);
export const ANDROID_CERTIFICATES = fingerprints(setting(process.env.ANDROID_CERT_SHA256));
