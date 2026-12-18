import { describe, expect, it } from "vitest";

import { appId, PRODUCT, siteUrl } from "./product.ts";

describe("product", () => {
    it("falls back to the defaults", () => {
        expect(siteUrl(undefined)).toBe("https://rally.app");
        expect(appId("")).toBe(PRODUCT.appId);
    });

    it("keeps only the origin of a site address", () => {
        expect(siteUrl("http://rally.localhost/play/")).toBe("http://rally.localhost");
    });

    it("accepts an id that works on both stores and refuses others", () => {
        expect(appId("com.example.rally")).toBe("com.example.rally");
        expect(() => appId("com.example.Rally-app")).toThrow();
        expect(() => appId("rally")).toThrow();
    });
});
