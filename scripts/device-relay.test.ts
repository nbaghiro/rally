import { describe, expect, it } from "vitest";

import { apnsPayload, pushUrl, recordingName } from "./device-relay.ts";

describe("device relay", () => {
    const push = {
        to: "ExponentPushToken[dev-1]",
        title: "priya.v challenged you",
        body: "Sprint, rated. Tap to answer.",
        data: { category: "challenge", url: "rally:///challenge?id=c1" },
    };

    it("puts the push's data where expo-notifications reads it", () => {
        expect(apnsPayload(push, "app.rally.duels")).toEqual({
            "Simulator Target Bundle": "app.rally.duels",
            aps: {
                alert: { title: "priya.v challenged you", body: "Sprint, rated. Tap to answer." },
                sound: "default",
            },
            body: { category: "challenge", url: "rally:///challenge?id=c1" },
        });
    });

    it("reads the deep link a push opens", () => {
        expect(pushUrl(push)).toBe("rally:///challenge?id=c1");
        expect(pushUrl({ to: "x" })).toBeNull();
        expect(pushUrl({ to: "x", data: { url: 4 } })).toBeNull();
    });

    it("keeps recording names inside .tmp/motion", () => {
        expect(recordingName("duel-sprint")).toBe("duel-sprint");
        expect(() => recordingName("../escape")).toThrow();
        expect(() => recordingName("")).toThrow();
        expect(() => recordingName(3)).toThrow();
    });
});
