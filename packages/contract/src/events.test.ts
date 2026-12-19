import { describe, expect, it } from "vitest";

import { EventBatch } from "./events.ts";

describe("events", () => {
    const at = "2026-12-18T10:00:00.000Z";

    it("accepts a batch of named events with flat properties", () => {
        const batch = EventBatch.parse({
            events: [{ name: "match_found", props: { wait: 4.2, range: 60 }, at }],
        });
        expect(batch.events[0]?.props).toEqual({ wait: 4.2, range: 60 });
        expect(EventBatch.parse({ events: [{ name: "app_open", at }] }).events[0]?.props).toEqual(
            {},
        );
    });

    it("refuses unknown names, nested properties and empty batches", () => {
        expect(EventBatch.safeParse({ events: [{ name: "page_view", at }] }).success).toBe(false);
        const nested = { name: "app_open", props: { user: { email: "a@b.co" } }, at };
        expect(EventBatch.safeParse({ events: [nested] }).success).toBe(false);
        expect(EventBatch.safeParse({ events: [] }).success).toBe(false);
    });
});
