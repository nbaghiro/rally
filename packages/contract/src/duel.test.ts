import { describe, expect, it } from "vitest";

import { DuelClientMessage, DuelServerMessage, type DuelSnapshot } from "./duel.ts";

const MATCH = "0193e1a0-0000-7000-8000-0000000000aa";
const YOU = { id: "0193e1a0-0000-7000-8000-000000000001", username: "amara_o" };

describe("duel messages from the client", () => {
    it("accepts each mode's input", () => {
        const messages = [
            { type: "ping", id: 1, t: 1234.5 },
            { type: "answer", idx: 3, value: 282, elapsed: 1840, firstKey: 610, keys: [120, 95] },
            { type: "step", round: 0, a: 75, op: "×", b: 6, elapsed: 4200 },
            { type: "undo", round: 0 },
            { type: "reset", round: 0 },
            { type: "sum", round: 2, value: 141, elapsed: 2300, firstKey: 700, keys: [110, 90] },
            { type: "focus", state: "background" },
            { type: "resign" },
            { type: "rematch", want: true },
            { type: "leave" },
        ];
        for (const message of messages) {
            expect(DuelClientMessage.parse(message), message.type).toEqual(message);
        }
    });

    it("refuses negative times, unknown types and extra-long key logs", () => {
        const answer = { type: "answer", idx: 3, value: 282, firstKey: 610, keys: [] };
        expect(DuelClientMessage.safeParse({ ...answer, elapsed: -1 }).success).toBe(false);
        expect(DuelClientMessage.safeParse({ type: "win" }).success).toBe(false);
        const keys = Array.from({ length: 17 }, () => 100);
        expect(DuelClientMessage.safeParse({ ...answer, elapsed: 5, keys }).success).toBe(false);
    });
});

describe("duel messages from the server", () => {
    it("accepts a reconnect snapshot of a Sprint duel", () => {
        const snapshot: DuelSnapshot = {
            type: "snapshot",
            matchId: MATCH,
            mode: "sprint",
            kind: "queue",
            rated: true,
            generator: 1,
            settings: null,
            you: 0,
            seats: [
                { seat: 0, player: YOU, ghost: false, rating: 1412, provisional: false },
                {
                    seat: 1,
                    player: { id: "0193e1a0-0000-7000-8000-000000000002", username: "priya.v" },
                    ghost: true,
                    rating: 1409,
                    provisional: false,
                },
            ],
            phase: "playing",
            now: 1_766_000_000_000,
            startAt: 1_765_999_990_000,
            endsAt: 1_766_000_080_000,
            scores: [7, 6],
            connected: [true, true],
            sprint: {
                idx: 7,
                wrong: 1,
                lockedUntil: null,
                questions: [{ idx: 7, template: 12, a: 47, op: "×", b: 6, answer: 282 }],
                positions: [7, 6],
            },
            reach: null,
            recall: null,
        };
        expect(DuelServerMessage.parse(snapshot)).toEqual(snapshot);
    });

    it("accepts the result with the rating maths", () => {
        const result = {
            type: "result",
            ending: "finished",
            seats: [
                {
                    seat: 0,
                    result: 1,
                    place: 1,
                    score: 20,
                    rating: 1412,
                    ratingAfter: 1427.5,
                    deviation: 62,
                    deviationAfter: 61.2,
                    expected: 0.51,
                },
                {
                    seat: 1,
                    result: 0,
                    place: 2,
                    score: 16,
                    rating: 1409,
                    ratingAfter: null,
                    deviation: 70,
                    deviationAfter: null,
                    expected: 0.49,
                },
            ],
            saving: true,
            ghost: true,
            rematchRated: false,
            rematchUntil: null,
        };
        expect(DuelServerMessage.parse(result)).toEqual(result);
        const badResult = { ...result, seats: [{ ...result.seats[0], result: 0.25 }] };
        expect(DuelServerMessage.safeParse(badResult).success).toBe(false);
    });

    it("accepts a Recall sequence and a Reach round", () => {
        const sequence = {
            type: "sequence",
            round: 0,
            level: 0,
            numbers: [4, 9, 2],
            flashMs: 900,
            blankMs: 100,
            startsAt: 1_766_000_000_000,
            answerBy: 1_766_000_011_000,
        };
        expect(DuelServerMessage.parse(sequence)).toEqual(sequence);
        const round = {
            type: "round",
            round: 1,
            attempt: 0,
            tiles: [75, 6, 25, 8, 3],
            target: 467,
            startsAt: 1_766_000_000_000,
            endsAt: 1_766_000_040_000,
        };
        expect(DuelServerMessage.parse(round)).toEqual(round);
    });
});
