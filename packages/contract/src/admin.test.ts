import { describe, expect, it } from "vitest";

import {
    ACTION_ROLES,
    ADMIN_ROUTES,
    AdminAction,
    type AdminRoute,
    ConfigChange,
    mayAct,
    mayCall,
} from "./admin.ts";

describe("admin routes", () => {
    const entries = Object.entries(ADMIN_ROUTES) as [string, AdminRoute][];

    it("sits under /v1/admin and gives bodies only to writes", () => {
        for (const [key, route] of entries) {
            expect(key, key).toMatch(/^(GET|POST|PUT) \/v1\/admin(\/[a-z:]+)*$/);
            if (key.startsWith("GET ")) expect(route.body, key).toBeUndefined();
            else expect(route.body, key).toBeDefined();
            expect(route.roles, key).toContain("admin");
        }
    });

    it("keeps the schedule and config with admins, and the hold queue from support", () => {
        expect(mayCall("support", "GET /v1/admin/puzzles")).toBe(false);
        expect(mayCall("moderator", "PUT /v1/admin/config")).toBe(false);
        expect(mayCall("support", "GET /v1/admin/holds")).toBe(false);
        expect(mayCall("reviewer", "GET /v1/admin/holds")).toBe(true);
    });

    it("lets admins take every action and support only grant Pro", () => {
        for (const type of Object.keys(ACTION_ROLES) as (keyof typeof ACTION_ROLES)[]) {
            expect(mayAct("admin", type), type).toBe(true);
            expect(mayAct("support", type), type).toBe(type === "grant");
        }
    });
});

describe("admin bodies", () => {
    const id = "0193f9a2-7c1e-7000-8000-000000000001";

    it("needs a reason for every action", () => {
        expect(AdminAction.safeParse({ type: "warn", playerId: id }).success).toBe(false);
        expect(AdminAction.safeParse({ type: "warn", playerId: id, reason: " " }).success).toBe(
            false,
        );
        expect(
            AdminAction.safeParse({ type: "ban", playerId: id, days: null, reason: "Solver use" })
                .success,
        ).toBe(true);
        expect(ConfigChange.safeParse({ key: "min_protocol", version: 2 }).success).toBe(false);
    });
});
