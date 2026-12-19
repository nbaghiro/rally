import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
    MAX_MESSAGE_LENGTH,
    PROTOCOL,
    Ping,
    bearerFromProtocols,
    parseMessage,
    socketProtocols,
} from "./protocol.ts";

describe("socket protocols", () => {
    it("carries the JWT as a second subprotocol and reads it back", () => {
        const offered = socketProtocols("eyJ.abc.def");
        expect(offered).toEqual([PROTOCOL, "bearer.eyJ.abc.def"]);
        expect(bearerFromProtocols(offered.join(", "))).toBe("eyJ.abc.def");
    });

    it("refuses a list without this protocol or without a token", () => {
        expect(bearerFromProtocols(null)).toBeNull();
        expect(bearerFromProtocols("rally.v0, bearer.eyJ.abc.def")).toBeNull();
        expect(bearerFromProtocols(`${PROTOCOL}, bearer.`)).toBeNull();
        expect(bearerFromProtocols(PROTOCOL)).toBeNull();
    });
});

describe("parseMessage", () => {
    const Message = z.object({ type: z.literal("ping"), id: z.number() });

    it("parses a valid frame", () => {
        expect(parseMessage(Message, '{"type":"ping","id":3}')).toEqual({
            ok: true,
            message: { type: "ping", id: 3 },
        });
    });

    it("reports malformed, binary and oversized frames without throwing", () => {
        expect(parseMessage(Message, "{nope")).toEqual({ ok: false, reason: "malformed" });
        expect(parseMessage(Message, '{"type":"pong","id":3}')).toEqual({
            ok: false,
            reason: "malformed",
        });
        expect(parseMessage(Message, new ArrayBuffer(4))).toEqual({
            ok: false,
            reason: "malformed",
        });
        expect(parseMessage(Message, " ".repeat(MAX_MESSAGE_LENGTH + 1))).toEqual({
            ok: false,
            reason: "too_large",
        });
    });
});

describe("ping", () => {
    it("takes the client's latest round trip when it has one", () => {
        expect(Ping.parse({ type: "ping", id: 1, t: 5 })).toEqual({ type: "ping", id: 1, t: 5 });
        expect(Ping.parse({ type: "ping", id: 2, t: 5, rtt: 80 }).rtt).toBe(80);
        expect(Ping.safeParse({ type: "ping", id: 3, t: 5, rtt: -1 }).success).toBe(false);
    });
});
