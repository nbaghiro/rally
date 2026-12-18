// Runs the match-end write shape from inside a Durable Object: one transaction with
// `insert ... on conflict do nothing` sent twice, so the second must write nothing. It uses the
// database seam with either driver and times each transaction, connection included.
import { DurableObject } from "cloudflare:workers";

import { httpDriver, pgDriver, type Driver, type DriverName } from "@rally/db/driver";
import { neonHttpStandIn } from "@rally/db/neon-http-stand-in";

import type { Env } from "./env.ts";

export type ProbeResult = {
    driver: DriverName;
    runs: number;
    firstMs: number;
    p50Ms: number;
    p95Ms: number;
    maxMs: number;
    conflictsIgnored: boolean;
    standIn: boolean;
};

const STATEMENTS = (id: string) => [
    {
        text: "create temp table if not exists probe (id text primary key, at timestamptz) on commit drop",
    },
    { text: "insert into probe (id, at) values ($1, now()) on conflict do nothing", values: [id] },
    { text: "insert into probe (id, at) values ($1, now()) on conflict do nothing", values: [id] },
];

function percentile(sorted: number[], p: number): number {
    return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0;
}

export class Probe extends DurableObject<Env> {
    private driver(name: DriverName): { driver: Driver; standIn: boolean } {
        if (name === "pg")
            return { driver: pgDriver(this.env.HYPERDRIVE.connectionString), standIn: false };
        if (this.env.NEON_HTTP_URL)
            return { driver: httpDriver(this.env.NEON_HTTP_URL), standIn: false };
        if (this.env.SPIKE_ENV !== "local")
            throw new Error("NEON_HTTP_URL is required off this machine.");
        const local = this.env.HYPERDRIVE.connectionString;
        return { driver: httpDriver(local, { fetch: neonHttpStandIn(local) }), standIn: true };
    }

    async run(name: DriverName, runs: number): Promise<ProbeResult> {
        const { driver, standIn } = this.driver(name);
        const times: number[] = [];
        let conflictsIgnored = true;
        for (let index = 0; index < runs; index += 1) {
            const started = performance.now();
            const [, first, second] = await driver.transaction(STATEMENTS(crypto.randomUUID()));
            times.push(performance.now() - started);
            if (first?.rowCount !== 1 || second?.rowCount !== 0) conflictsIgnored = false;
        }
        await driver.close();
        const sorted = times.slice(1).sort((a, b) => a - b);
        return {
            driver: name,
            runs,
            firstMs: times[0] ?? 0,
            p50Ms: percentile(sorted, 50),
            p95Ms: percentile(sorted, 95),
            maxMs: sorted.at(-1) ?? 0,
            conflictsIgnored,
            standIn,
        };
    }
}
