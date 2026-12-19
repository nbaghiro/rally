import { describe, expect, it } from "vitest";

import { RoomClientMessage, RoomServerMessage, RoomSettings } from "./room.ts";

describe("room settings", () => {
    it("defaults each mode's length, difficulty and rated setting", () => {
        expect(RoomSettings.parse({ mode: "sprint" })).toEqual({
            mode: "sprint",
            length: { kind: "target", value: 20 },
            band: "auto",
            templates: null,
            rated: false,
        });
        expect(RoomSettings.parse({ mode: "reach" })).toEqual({
            mode: "reach",
            bestOf: 5,
            band: "auto",
            rated: false,
        });
    });

    it("refuses lengths the host can't pick", () => {
        const sprint = { mode: "sprint", length: { kind: "target", value: 25 } };
        expect(RoomSettings.safeParse(sprint).success).toBe(false);
        expect(RoomSettings.safeParse({ mode: "reach", bestOf: 4 }).success).toBe(false);
        expect(RoomSettings.safeParse({ mode: "reach", band: 3 }).success).toBe(false);
    });
});

describe("room socket", () => {
    it("carries host actions and the room state", () => {
        expect(RoomClientMessage.parse({ type: "ready", ready: true })).toEqual({
            type: "ready",
            ready: true,
        });
        const state = {
            type: "room",
            code: "KQ7M2P",
            host: "0193e1a0-0000-7000-8000-000000000001",
            members: [
                {
                    player: { id: "0193e1a0-0000-7000-8000-000000000001", username: "amara_o" },
                    ready: true,
                    connected: true,
                    joinedAt: 1_766_000_000_000,
                },
            ],
            capacity: 4,
            settings: RoomSettings.parse({ mode: "recall" }),
            state: "lobby",
            matchId: null,
            closesAt: 1_766_001_800_000,
            board: [
                {
                    player: { id: "0193e1a0-0000-7000-8000-000000000001", username: "amara_o" },
                    played: 2,
                    wins: 1,
                    points: 34,
                },
            ],
        };
        expect(RoomServerMessage.parse(state)).toEqual(state);
        expect(RoomServerMessage.safeParse({ ...state, capacity: 6 }).success).toBe(false);
        const older = Object.fromEntries(Object.entries(state).filter(([k]) => k !== "board"));
        expect(RoomServerMessage.parse(older)).toEqual({ ...older, board: [] });
    });
});
