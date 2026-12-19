import { describe, expect, it } from "vitest";

import { foldUsername, usernameCandidates, usernameProblem, usernameStem } from "./usernames.ts";

function seeded(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
        return state / 2_147_483_648;
    };
}

describe("usernames", () => {
    it("accepts ordinary names", () => {
        for (const name of ["amara_o", "priya.v", "tomasz.r", "new_player", "abc", "x2y"]) {
            expect(usernameProblem(name), name).toBeNull();
        }
    });

    it("refuses the wrong shape", () => {
        for (const name of ["ab", "a".repeat(21), "Amara", "amara o", "_amara", "amara.", "a..b"]) {
            expect(usernameProblem(name), name).toBe("invalid");
        }
        expect(usernameProblem("12345")).toBe("invalid");
    });

    it("refuses reserved words, alone, as a part or as a prefix", () => {
        for (const name of [
            "rally",
            "admin",
            "support",
            "r.a.l.l.y",
            "rally_team",
            "admin_amara",
        ]) {
            expect(usernameProblem(name), name).toBe("reserved");
        }
        expect(usernameProblem("support.desk")).toBe("reserved");
    });

    it("catches blocked words spaced out, in digits or with repeated letters", () => {
        for (const name of ["f.u.c.k", "fuuuck_you", "sh1t_head", "b1tch", "ass", "big.ass"]) {
            expect(usernameProblem(name), name).toBe("blocked");
        }
    });

    it("leaves ordinary words that contain a short blocked word", () => {
        for (const name of [
            "classic",
            "assess",
            "therapist_jo",
            "cucumber",
            "dickens_fan",
            "grapes",
            "analyst",
        ]) {
            expect(usernameProblem(name), name).not.toBe("blocked");
        }
    });

    it("folds digits and separators", () => {
        expect(foldUsername("s3x_0n")).toBe("sexon");
    });

    it("makes a stem from an email or falls back", () => {
        expect(usernameStem("Amara.Okafor@example.com")).toBe("amara.okafor");
        expect(usernameStem("Zoë Ångström")).toBe("zoe_angstrom");
        expect(usernameStem("42@example.com")).toBe("racer");
        expect(usernameStem("admin@example.com")).toBe("racer");
    });

    it("offers the stem first, then valid variations", () => {
        const names = usernameCandidates("amara_o", seeded(7), 5);
        expect(names[0]).toBe("amara_o");
        expect(names).toHaveLength(5);
        for (const name of names) expect(usernameProblem(name)).toBeNull();
    });
});
