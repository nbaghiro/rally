import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DEMO_ACCOUNTS, DEMO_GUEST_ID } from "@rally/db/demo";
import { testDatabase, type TestDatabase } from "@rally/db/fixtures";
import { pickGhost } from "@rally/db/ghosts";
import { proFor } from "@rally/db/money";
import { ratingMismatches } from "@rally/db/ratings";
import { standings } from "@rally/db/safety";
import { DIVISIONS, DIVISION_FLOORS } from "@rally/rules/divisions";

import { rebuild } from "./rebuild-ratings.ts";
import { seed } from "./seed.ts";

let t: TestDatabase;
const now = Date.now();
let counts: Record<string, number>;

beforeAll(async () => {
    t = await testDatabase(0);
    counts = await seed(t.db, { now, players: 120, duels: 900 });
});
afterAll(() => t.drop());

async function one<T>(text: string, values: unknown[] = []): Promise<T> {
    const { rows } = await t.db.query({ text, values });
    return rows[0] as T;
}

describe("the seed", () => {
    it("writes players, matches, puzzles, leagues and staff", () => {
        expect(counts.players).toBe(129);
        expect(counts.matches).toBeGreaterThan(2500);
        expect(counts.puzzles).toBe(68);
        expect(counts.staff).toBe(4);
    });

    it("leaves ratings exactly as rebuild-ratings computes them", async () => {
        expect(await ratingMismatches(t.db)).toEqual([]);
        expect(await rebuild(t.db, false)).toEqual([]);
    });

    it("has players in every division in every mode", async () => {
        const { rows } = await t.db.query({ text: "select mode, rating from ratings" });
        for (const mode of ["sprint", "reach", "recall"]) {
            const ratings = rows.filter((r) => r.mode === mode).map((r) => r.rating as number);
            for (const division of DIVISIONS) {
                const floor = DIVISION_FLOORS[division];
                const next = DIVISIONS[DIVISIONS.indexOf(division) + 1];
                const ceiling = next ? DIVISION_FLOORS[next] : Infinity;
                expect(
                    ratings.some((r) => r >= floor && r < ceiling),
                    `${mode} ${division}`,
                ).toBe(true);
            }
        }
    });

    it("fills the ghost pool for every mode and question band", async () => {
        const bands: Record<string, number[]> = {
            sprint: [900, 1200, 1600, 1900],
            reach: [1000, 1400, 1800],
            recall: [1000, 1300, 1650, 1900],
        };
        for (const [mode, ratings] of Object.entries(bands)) {
            for (const rating of ratings) {
                const ghost = await pickGhost(t.db, {
                    mode: mode as "sprint",
                    rating,
                    seekerId: DEMO_ACCOUNTS.newcomer.id,
                    range: 150,
                });
                expect(ghost, `${mode} at ${rating}`).not.toBeNull();
            }
        }
        const beginner = await pickGhost(t.db, {
            mode: "sprint",
            rating: 1075,
            range: 75,
            seekerId: DEMO_ACCOUNTS.newcomer.id,
        });
        expect(beginner).not.toBeNull();
    });

    it("schedules the daily for the next 60 days", async () => {
        const row = await one<{ n: number }>(
            "select count(*)::integer as n from puzzles where day between current_date and current_date + 59",
        );
        expect(row.n).toBe(60);
    });

    it("puts leagues in several timezone bands, last week settled", async () => {
        const bands = await one<{ n: number }>(
            "select count(distinct band)::integer as n from leagues",
        );
        expect(bands.n).toBeGreaterThanOrEqual(4);
        const settled = await one<{ n: number }>(
            "select count(*)::integer as n from members where move is not null",
        );
        expect(settled.n).toBeGreaterThan(0);
        const amara = await one<{ n: number }>(
            "select count(*)::integer as n from members where player_id = $1",
            [DEMO_ACCOUNTS.amara.id],
        );
        expect(amara.n).toBe(2);
    });

    it("has the held, Pro, trialling, teen, leaving and guest players the demos need", async () => {
        const held = await standings(t.db, [DEMO_ACCOUNTS.held.id]);
        expect(held.get(DEMO_ACCOUNTS.held.id)?.held).toBe(true);
        expect(await proFor(t.db, DEMO_ACCOUNTS.pro.id)).toMatchObject({
            pro: true,
            status: "active",
        });
        expect(await proFor(t.db, DEMO_ACCOUNTS.trial.id)).toMatchObject({
            pro: true,
            status: "trial",
        });
        expect(await proFor(t.db, DEMO_ACCOUNTS.priya.id)).toMatchObject({
            pro: false,
            status: "ended",
        });
        const people = await t.db.query({
            text: `select id, born::text as born, deleted_at is not null as leaving, signed_up_at is null as guest
                from players where id = any($1::uuid[])`,
            values: [[DEMO_ACCOUNTS.teen.id, DEMO_ACCOUNTS.leaving.id, DEMO_GUEST_ID]],
        });
        const byId = new Map(people.rows.map((r) => [r.id, r]));
        expect(byId.get(DEMO_ACCOUNTS.teen.id)?.born).toBe("2011-03-01");
        expect(byId.get(DEMO_ACCOUNTS.leaving.id)?.leaving).toBe(true);
        expect(byId.get(DEMO_GUEST_ID)?.guest).toBe(true);
        const staff = await one<{ roles: string[] }>(
            "select array_agg(role order by role) as roles from staff",
        );
        expect(staff.roles).toEqual(["admin", "moderator", "reviewer", "support"]);
        const board = await one<{ n: number }>(
            "select count(*)::integer as n from boards where mode = 'sprint'",
        );
        expect(board.n).toBeGreaterThan(20);
        const newcomer = await one<{ n: number }>(
            "select count(*)::integer as n from ratings where player_id = $1",
            [DEMO_ACCOUNTS.newcomer.id],
        );
        expect(newcomer.n).toBe(0);
    });
});
