import { describe, expect, it } from "vitest";

import { type PurchaseEvent, proState } from "./pro.ts";

const DAY = 86_400_000;
const T = Date.UTC(2026, 11, 1);
const YEAR = "rally_pro_yearly";

function event(type: PurchaseEvent["type"], at: number, expiresAt: number | null = null) {
    return { type, product: YEAR, at, expiresAt } satisfies PurchaseEvent;
}

describe("Pro state", () => {
    it("is off with a trial available for a new player", () => {
        expect(proState([], T)).toMatchObject({ pro: false, status: "none", trialAvailable: true });
    });

    it("runs the 7-day trial, then converts on renewal", () => {
        const trial = event("trial", T, T + 7 * DAY);
        expect(proState([trial], T + DAY)).toMatchObject({
            pro: true,
            status: "trial",
            renews: true,
            trialAvailable: false,
        });
        const renewal = event("renewal", T + 7 * DAY, T + 372 * DAY);
        expect(proState([renewal, trial], T + 8 * DAY)).toMatchObject({
            pro: true,
            status: "active",
            expiresAt: T + 372 * DAY,
        });
    });

    it("ends when a trial lapses without a renewal event yet", () => {
        const trial = event("trial", T, T + 7 * DAY);
        expect(proState([trial], T + 7 * DAY)).toMatchObject({ pro: false, status: "ended" });
    });

    it("keeps Pro after a cancellation until the period ends", () => {
        const events = [event("initial_purchase", T, T + 30 * DAY), event("cancellation", T + DAY)];
        expect(proState(events, T + 2 * DAY)).toMatchObject({
            pro: true,
            status: "cancelled",
            renews: false,
        });
        expect(proState(events, T + 30 * DAY).pro).toBe(false);
        const back = [...events, event("uncancellation", T + 3 * DAY)];
        expect(proState(back, T + 4 * DAY)).toMatchObject({ status: "active", renews: true });
    });

    it("keeps Pro through the grace period of a billing problem, then ends it", () => {
        const events = [
            event("initial_purchase", T, T + 30 * DAY),
            event("billing_issue", T + 30 * DAY, T + 46 * DAY),
        ];
        expect(proState(events, T + 40 * DAY)).toMatchObject({ pro: true, status: "grace" });
        expect(proState(events, T + 46 * DAY)).toMatchObject({ pro: false, status: "ended" });
    });

    it("ends at once on a refund or expiration", () => {
        const bought = event("initial_purchase", T, T + 365 * DAY);
        expect(proState([bought, event("refund", T + DAY)], T + 2 * DAY).pro).toBe(false);
        expect(proState([bought, event("expiration", T + DAY)], T + 2 * DAY).pro).toBe(false);
        expect(proState([bought, event("refund", T + DAY)], T + 2 * DAY).trialAvailable).toBe(
            false,
        );
    });

    it("ignores events from the future", () => {
        expect(proState([event("initial_purchase", T + DAY, T + 31 * DAY)], T).pro).toBe(false);
    });
});
