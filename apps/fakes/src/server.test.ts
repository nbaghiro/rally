import { afterEach, describe, expect, it } from "vitest";

import { startFakes } from "./server.ts";

const before = process.env.NODE_ENV;

afterEach(() => {
    process.env.NODE_ENV = before;
});

describe("fakes server", () => {
    it("never starts in production", async () => {
        process.env.NODE_ENV = "production";
        await expect(startFakes()).rejects.toThrow("never run in production");
    });

    it("answers its health check and records pushes", async () => {
        const fakes = await startFakes();
        try {
            const health = await fetch(`${fakes.url}/health`);
            expect(await health.json()).toEqual({ ok: true });
            const sent = await fetch(`${fakes.url}/push/--/api/v2/push/send`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify([{ to: "ExponentPushToken[test]", title: "Your move" }]),
            });
            expect(sent.status).toBe(200);
            expect(fakes.pushes).toEqual([{ to: "ExponentPushToken[test]", title: "Your move" }]);
        } finally {
            await fakes.close();
        }
    });

    it("issues Apple identity tokens for test scripts", async () => {
        const fakes = await startFakes();
        try {
            const reply = await fetch(`${fakes.url}/apple/test/token`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ email: "player@example.com" }),
            });
            const { id_token: token } = (await reply.json()) as { id_token: string };
            const claims = JSON.parse(
                Buffer.from(token.split(".")[1] ?? "", "base64url").toString(),
            ) as { aud: string; iss: string };
            expect(claims.aud).toBe("app.rally.duels");
            expect(claims.iss).toBe(`${fakes.url}/apple`);
        } finally {
            await fakes.close();
        }
    });

    it("reports an unreachable Worker when sending a purchase", async () => {
        process.env.WORKER_URL = "http://127.0.0.1:1";
        const fakes = await startFakes();
        try {
            const reply = await fetch(`${fakes.url}/revenuecat/send`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ type: "INITIAL_PURCHASE", app_user_id: "p1" }),
            });
            expect(reply.status).toBe(502);
            expect(fakes.purchases).toHaveLength(1);
        } finally {
            delete process.env.WORKER_URL;
            await fakes.close();
        }
    });

    it("sends a refund as RevenueCat does, a cancellation by customer support", async () => {
        process.env.WORKER_URL = "http://127.0.0.1:1";
        const fakes = await startFakes();
        try {
            await fetch(`${fakes.url}/revenuecat/send`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ type: "REFUND", app_user_id: "p1" }),
            });
            expect(fakes.purchases[0]?.type).toBe("CANCELLATION");
            expect(fakes.purchases[0]?.cancel_reason).toBe("CUSTOMER_SUPPORT");
        } finally {
            delete process.env.WORKER_URL;
            await fakes.close();
        }
    });
});
