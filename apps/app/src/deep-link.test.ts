import { describe, expect, it } from "vitest";

import {
    duelShowing,
    holdDuringDuel,
    needsFor,
    pushPath,
    readLink,
    rememberNext,
    roomCode,
    routeFor,
    takeNext,
    takeWaiting,
} from "./deep-link.ts";

const SITE = "https://rally.app";

describe("pushPath", () => {
    it("opens the path in a push's link, as the Worker writes it", () => {
        expect(pushPath({ category: "challenge", url: "rally:///challenge?id=c1" }, SITE)).toBe(
            "/challenge?id=c1",
        );
        expect(pushPath({ category: "league", url: "rally:///league" }, SITE)).toBe("/league");
        expect(pushPath({ url: "rally:///r/kq7m2p" }, SITE)).toBe("/r/KQ7M2P");
    });

    it("ignores pushes without a Rally link", () => {
        expect(pushPath(null, SITE)).toBeNull();
        expect(pushPath({ category: "challenge" }, SITE)).toBeNull();
        expect(pushPath({ url: 42 }, SITE)).toBeNull();
        expect(pushPath({ url: "https://elsewhere.test/x" }, SITE)).toBeNull();
    });
});

describe("readLink", () => {
    it("reads site links and drops the web player's prefix", () => {
        expect(readLink("https://rally.app/r/kq7m2p", SITE)).toBe("/r/KQ7M2P");
        expect(readLink("https://rally.app/u/amara_o", SITE)).toBe("/u/amara_o");
        expect(readLink("https://rally.app/d/214", SITE)).toBe("/d/214");
        expect(readLink("https://rally.app/play", SITE)).toBe("/");
        expect(readLink("https://rally.app/play/auth?handoff=abc", SITE)).toBe("/auth?handoff=abc");
        expect(readLink("https://rally.app/auth?code=123456&email=a%40b.test", SITE)).toBe(
            "/auth?code=123456&email=a%40b.test",
        );
    });

    it("reads the scheme with and without a host", () => {
        expect(readLink("rally://auth?handoff=xyz", SITE)).toBe("/auth?handoff=xyz");
        expect(readLink("rally:///dev?as=amara", SITE)).toBe("/dev?as=amara");
        expect(readLink("rally://r/KQ7M2P", SITE)).toBe("/r/KQ7M2P");
    });

    it("sends a broken room code to the join screen", () => {
        expect(readLink("https://rally.app/r/KQ7M20", SITE)).toBe("/join");
    });

    it("leaves other links alone", () => {
        expect(readLink("https://example.com/r/KQ7M2P", SITE)).toBeNull();
        expect(readLink("exp+rally://expo-development-client/?url=x", SITE)).toBeNull();
    });
});

describe("routeFor", () => {
    it("opens links that need nothing as they are", () => {
        expect(routeFor("/auth?handoff=x", "out")).toBe("/auth?handoff=x");
        expect(needsFor("/join")).toBe("none");
    });

    it("sends guests to Save your rating for rooms and profiles", () => {
        expect(routeFor("/r/KQ7M2P", "guest")).toBe("/save?next=%2Fr%2FKQ7M2P&room=KQ7M2P");
        expect(routeFor("/u/amara_o", "out")).toBe("/save?next=%2Fu%2Famara_o");
        expect(routeFor("/r/KQ7M2P", "in")).toBe("/r/KQ7M2P");
    });

    it("waits for the session at launch and finishes a profile first", () => {
        expect(routeFor("/r/KQ7M2P", "loading")).toBe("/?next=%2Fr%2FKQ7M2P");
        expect(routeFor("/d/214", "profile")).toBe("/sign-up");
    });

    it("makes a guest for the daily when nobody is in", () => {
        expect(routeFor("/d/214", "out")).toBe("/?next=%2Fd%2F214");
        expect(routeFor("/d/214", "guest")).toBe("/d/214");
    });
});

describe("roomCode and the path after sign-in", () => {
    it("reads typed codes", () => {
        expect(roomCode(" kq7-m2p ")).toBe("KQ7M2P");
        expect(roomCode("KQ7M2O")).toBeNull();
        expect(roomCode("KQ7")).toBeNull();
    });

    it("keeps one app path and refuses anything else", () => {
        rememberNext("/r/KQ7M2P");
        expect(takeNext()).toBe("/r/KQ7M2P");
        expect(takeNext()).toBeNull();
        rememberNext("https://example.com");
        expect(takeNext()).toBeNull();
        rememberNext("//example.com");
        expect(takeNext()).toBeNull();
    });
});

describe("links during a duel", () => {
    it("holds a link until the duel has gone, and gives it back once", () => {
        expect(holdDuringDuel("/u/priya.v")).toBeNull();
        expect(takeWaiting()).toBeNull();
        duelShowing("/duel/m1");
        expect(holdDuringDuel("/duel/m1")).toBeNull();
        expect(holdDuringDuel("/u/priya.v")).toBe("/duel/m1");
        duelShowing(null);
        expect(takeWaiting()).toBe("/u/priya.v");
        expect(takeWaiting()).toBeNull();
    });
});
