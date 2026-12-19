import { describe, expect, it } from "vitest";

import { PROTOCOL } from "./protocol.ts";
import { PlayerClientMessage, PlayerServerMessage } from "./player.ts";
import { QueueCall, queueKey } from "./queue.ts";

const ME = "0193e1a0-0000-7000-8000-000000000001";
const FRIEND = "0193e1a0-0000-7000-8000-000000000002";

describe("player socket", () => {
    it("carries search, ghost and challenge messages from the client", () => {
        const messages = [
            { type: "search", mode: "sprint", rated: true },
            { type: "cancel" },
            { type: "acceptGhost", offer: "g1" },
            { type: "challenge", to: FRIEND, mode: "reach", rated: false },
            { type: "cancelChallenge" },
            { type: "answerChallenge", id: "c1", accept: true },
        ];
        for (const message of messages) {
            expect(PlayerClientMessage.parse(message), message.type).toEqual(message);
        }
    });

    it("greets with the active match and relays queue events", () => {
        const hello = {
            type: "hello",
            protocol: PROTOCOL,
            now: 1_766_000_000_000,
            activeMatch: null,
            online: [FRIEND],
            challenges: [],
            outgoing: null,
        };
        expect(PlayerServerMessage.parse(hello)).toEqual(hello);
        const matched = {
            type: "matched",
            matchId: "0193e1a0-0000-7000-8000-0000000000aa",
            mode: "sprint",
            rated: true,
            kind: "queue",
            opponent: {
                seat: 1,
                player: { id: FRIEND, username: "maya_k" },
                ghost: false,
                rating: 1388,
                provisional: false,
            },
            revealUntil: 1_766_000_003_000,
        };
        expect(PlayerServerMessage.parse(matched)).toEqual(matched);
        expect(PlayerServerMessage.safeParse({ ...hello, protocol: "rally.v0" }).success).toBe(
            false,
        );
    });
});

describe("queue", () => {
    it("names one queue per mode and rated setting", () => {
        expect(queueKey("sprint", true)).toBe("sprint:rated");
        expect(queueKey("recall", false)).toBe("recall:unrated");
    });

    it("carries a ticket from Player to Queue", () => {
        const join = {
            type: "join",
            ticket: {
                playerId: ME,
                mode: "sprint",
                rated: true,
                rating: 1412,
                deviation: 62,
                provisional: false,
                region: "LHR",
                joinedAt: 1_766_000_000_000,
                blocked: [],
                held: false,
                guest: false,
                pairs: { [FRIEND]: [1_765_990_000_000] },
            },
        };
        expect(QueueCall.parse(join)).toEqual(join);
    });
});
