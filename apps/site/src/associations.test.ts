import { describe, expect, it } from "vitest";

import { appleAppSiteAssociation, assetLinks, fingerprints } from "./associations.ts";

const PRINT = Array.from({ length: 32 }, () => "AB").join(":");

describe("app link files", () => {
    it("lists no app until the team id is set", () => {
        expect(appleAppSiteAssociation(null).applinks.details).toEqual([]);
        expect(appleAppSiteAssociation("short").applinks.details).toEqual([]);
    });

    it("opens sign-in, room, profile and daily links in the app", () => {
        const [detail] = appleAppSiteAssociation("ABCDE12345", "app.rally.duels").applinks.details;
        expect(detail?.appIDs).toEqual(["ABCDE12345.app.rally.duels"]);
        expect(detail?.components.map((c) => c["/"])).toEqual([
            "/auth",
            "/auth/*",
            "/r/*",
            "/u/*",
            "/d/*",
        ]);
    });

    it("reads fingerprints from one comma-separated setting", () => {
        expect(fingerprints(` ${PRINT.toLowerCase()}, nonsense ,${PRINT}`)).toEqual([PRINT, PRINT]);
        expect(fingerprints(null)).toEqual([]);
    });

    it("lists the Android app only with a certificate", () => {
        expect(assetLinks([])).toEqual([]);
        expect(assetLinks([PRINT], "app.rally.duels")).toEqual([
            {
                relation: ["delegate_permission/common.handle_all_urls"],
                target: {
                    namespace: "android_app",
                    package_name: "app.rally.duels",
                    sha256_cert_fingerprints: [PRINT],
                },
            },
        ]);
    });
});
