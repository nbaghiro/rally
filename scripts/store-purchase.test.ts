import { afterEach, describe, expect, it, vi } from "vitest";

import { purchaseThenRefund, type Target } from "./store-purchase.ts";

function target(state: { pro: boolean }, refundWorks = true): Target {
    return {
        api: "http://localhost:19501",
        jwt: "token",
        store: "app_store",
        waitMs: 50,
        buy: async () => {
            state.pro = true;
        },
        refund: async () => {
            if (refundWorks) state.pro = false;
        },
    };
}

function serve(state: { pro: boolean }) {
    vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
            Response.json({
                pro: state.pro,
                status: state.pro ? "active" : "ended",
                product: state.pro ? "rally_pro_yearly" : null,
            }),
        ),
    );
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("purchaseThenRefund", () => {
    it("passes when Pro turns on with the purchase and off with the refund", async () => {
        const state = { pro: false };
        serve(state);
        const steps = await purchaseThenRefund(target(state));
        expect(steps.map((s) => s.ok)).toEqual([true, true, true]);
    });

    it("fails when the refund leaves Pro on", async () => {
        const state = { pro: false };
        serve(state);
        const steps = await purchaseThenRefund(target(state, false));
        expect(steps.at(-1)).toMatchObject({ name: "Pro off after the refund", ok: false });
    });

    it("stops when the account already has Pro", async () => {
        const state = { pro: true };
        serve(state);
        const steps = await purchaseThenRefund(target(state));
        expect(steps).toHaveLength(1);
        expect(steps[0]?.ok).toBe(false);
    });
});
