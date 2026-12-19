import { describe, expect, it } from "vitest";

import { linkText } from "./links.ts";

describe("linkText", () => {
    it("shows a room code in capitals", () => {
        expect(linkText("r", "kq7m2p")?.name).toBe("KQ7M2P");
    });

    it("refuses codes with letters rooms never use", () => {
        expect(linkText("r", "KQ7M2O")).toBeNull();
        expect(linkText("r", "KQ7M2")).toBeNull();
    });

    it("takes usernames and daily numbers as the app makes them", () => {
        expect(linkText("u", "amara_o")?.name).toBe("amara_o");
        expect(linkText("u", "a")).toBeNull();
        expect(linkText("d", "214")?.name).toBe("Daily No. 214");
        expect(linkText("d", "0")).toBeNull();
        expect(linkText("d", "x")).toBeNull();
    });

    it("ignores other prefixes", () => {
        expect(linkText("x", "KQ7M2P")).toBeNull();
    });
});
