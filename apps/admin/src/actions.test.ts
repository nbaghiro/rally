import { describe, expect, it } from "vitest";

import { AdminAction } from "@rally/contract/admin";

import { actionBody } from "./actions.tsx";

const player = { playerId: "0193f9a2-7c1e-7000-8000-000000000001" };
const fields = { reason: "Solver timings", days: "", mode: "reach" as const, since: "2026-12-01" };

describe("actionBody", () => {
    it("needs a reason", () => {
        expect(actionBody("warn", player, { ...fields, reason: " a " })).toBeNull();
    });

    it("builds bodies the contract accepts", () => {
        for (const body of [
            actionBody("warn", player, fields),
            actionBody("ban", player, fields),
            actionBody("ban", player, { ...fields, days: "7" }),
            actionBody("restrict", player, { ...fields, days: "3" }),
            actionBody("reset", player, fields),
            actionBody("refund", player, fields),
            actionBody("grant", player, { ...fields, days: "30" }),
            actionBody("void", { matchId: player.playerId }, fields),
        ]) {
            expect(body).not.toBeNull();
            expect(AdminAction.safeParse(body).success).toBe(true);
        }
    });

    it("keeps a permanent ban permanent and needs days for Pro", () => {
        expect(actionBody("ban", player, fields)).toMatchObject({ days: null });
        expect(actionBody("grant", player, fields)).toBeNull();
        expect(actionBody("grant", player, { ...fields, days: "0" })).toBeNull();
    });
});
