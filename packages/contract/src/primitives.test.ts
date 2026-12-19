import { describe, expect, it } from "vitest";

import { ROOM_ALPHABET, RoomCode, Username } from "./primitives.ts";

describe("primitives", () => {
    it("accepts usernames by the sign-up rule", () => {
        for (const name of ["amara_o", "priya.v", "abc", "a".repeat(20)]) {
            expect(Username.safeParse(name).success, name).toBe(true);
        }
        for (const name of ["ab", "a".repeat(21), "Amara", "amara o", "amara-o", ""]) {
            expect(Username.safeParse(name).success, name).toBe(false);
        }
    });

    it("builds room codes from 31 unambiguous characters", () => {
        expect(ROOM_ALPHABET).toHaveLength(31);
        for (const banned of ["0", "O", "1", "I", "L"]) expect(ROOM_ALPHABET).not.toContain(banned);
        for (const char of ROOM_ALPHABET) {
            expect(RoomCode.safeParse(char.repeat(6)).success, char).toBe(true);
        }
        expect(RoomCode.safeParse("KQ7M2P").success).toBe(true);
        for (const code of ["KQ7M2", "KQ7M2PP", "kq7m2p", "KQ0M2P", "KQIM2P", "KQLM2P"]) {
            expect(RoomCode.safeParse(code).success, code).toBe(false);
        }
    });
});
