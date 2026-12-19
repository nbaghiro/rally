import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { addPlayer, DAY, iso, testDatabase, type TestDatabase } from "./fixtures.ts";
import {
    createGuest,
    devicesFor,
    expectNameFree,
    freeUsernames,
    isGuest,
    nextUsernameChange,
    playerById,
    playerByUsername,
    rename,
    saveDevice,
    signUp,
    usernameFree,
    usernameState,
} from "./players.ts";

let t: TestDatabase;
const now = Date.now();

beforeAll(async () => {
    t = await testDatabase(0);
});
afterAll(() => t.drop());

describe("players", () => {
    it("start as guests and become accounts on sign-up", async () => {
        const id = randomUUID();
        await t.db.query(createGuest({ id, timezone: "Europe/London" }));
        expect(isGuest((await playerById(t.db, id))!)).toBe(true);
        await t.db.query(
            signUp({
                id,
                username: "Fresh_Start",
                born: "1998-07-01",
                country: "GB",
                timezone: "Europe/London",
                at: iso(now),
            }),
        );
        const found = await playerByUsername(t.db, "fresh_start");
        expect(found).toMatchObject({ id, born: "1998-07-01", country: "GB" });
        expect(found && isGuest(found)).toBe(false);
    });

    it("hold a released username for 30 days and limit changes to one per 30 days", async () => {
        const p = await addPlayer(t.db, "first.name");
        const other = await addPlayer(t.db, "someone");
        await t.db.transaction(rename(p, "second.name", iso(now - 10 * DAY)));
        expect((await playerById(t.db, p))?.username).toBe("second.name");
        expect(await usernameFree(t.db, "first.name", other, iso(now))).toBe(false);
        expect(await usernameFree(t.db, "first.name", p, iso(now))).toBe(true);
        expect(await usernameFree(t.db, "first.name", other, iso(now + 21 * DAY))).toBe(true);
        expect(await usernameFree(t.db, "SOMEONE", p, iso(now))).toBe(false);
        expect(await nextUsernameChange(t.db, p, iso(now))).toBe(iso(now + 20 * DAY));
        expect(await nextUsernameChange(t.db, p, iso(now + 21 * DAY))).toBeNull();
        await expect(t.db.transaction(rename(other, "first.name", iso(now)))).rejects.toThrow(
            /username held/,
        );
    });

    it("say whether a name is taken or held, and list the free ones in order", async () => {
        const p = await addPlayer(t.db, "kept.name");
        const other = await addPlayer(t.db, "watcher");
        await t.db.transaction(rename(p, "new.name", iso(now - DAY)));
        expect(await usernameState(t.db, "new.name", other, iso(now))).toBe("taken");
        expect(await usernameState(t.db, "kept.name", other, iso(now))).toBe("held");
        expect(await usernameState(t.db, "open.name", other, iso(now))).toBe("free");
        expect(
            await freeUsernames(
                t.db,
                ["new.name", "open.b", "kept.name", "open.a"],
                other,
                iso(now),
            ),
        ).toEqual(["open.b", "open.a"]);
        await expect(
            t.db.transaction([expectNameFree(other, "NEW.NAME", iso(now))]),
        ).rejects.toThrow(/username held/);
    });

    it("register devices and move an install to whoever signs in on it", async () => {
        const a = await addPlayer(t.db, "device_a");
        const b = await addPlayer(t.db, "device_b");
        const id = randomUUID();
        const device = {
            id,
            playerId: a,
            platform: "ios" as const,
            pushToken: "ExponentPushToken[local]",
            version: "1.0.0",
            integrity: "passed",
        };
        await t.db.query(saveDevice(device));
        await t.db.query(saveDevice({ ...device, playerId: b, integrity: null }));
        expect(await devicesFor(t.db, a)).toEqual([]);
        expect((await devicesFor(t.db, b))[0]).toMatchObject({ id, integrity: "passed" });
    });
});
