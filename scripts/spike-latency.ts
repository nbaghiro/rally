// The latency run: bot duels from wherever this runs (a laptop or VM in India for the real run)
// against the staging spike Worker. It records the round trip of every answer through the duel
// object, the edge round trip of a ping the object never sees, the colo the request entered at,
// the colo the object runs in, and where Cloudflare places this machine.
//
//   pnpm spike:latency --dry-run                local workerd (starts `pnpm spike` if needed)
//   pnpm spike:latency --url <staging spike>    the real run, 50 duels by default
//
// Options: --duels N, --parallel N, --questions N, --answer-ms N, --out file.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
    flag,
    LOCAL_SPIKE_URL,
    localSpike,
    percentile,
    round,
    runMany,
    type DuelPlan,
} from "./spike-bots.ts";

export type Placement = { colo: string; loc: string };

/** Cloudflare's view of this machine, from the Worker zone's trace page. */
export async function placement(url: string): Promise<Placement> {
    try {
        const text = await (await fetch(new URL("/cdn-cgi/trace", url))).text();
        const field = (name: string) =>
            new RegExp(`^${name}=(.+)$`, "m").exec(text)?.[1]?.trim() ?? "unknown";
        return { colo: field("colo"), loc: field("loc") };
    } catch {
        return { colo: "unknown", loc: "unknown" };
    }
}

export function counts(values: string[]): Record<string, number> {
    const found: Record<string, number> = {};
    for (const value of values) found[value] = (found[value] ?? 0) + 1;
    return found;
}

async function main(args: string[]): Promise<number> {
    const dryRun = args.includes("--dry-run");
    const url = flag(args, "url") ?? (dryRun ? LOCAL_SPIKE_URL : undefined);
    if (!url) {
        process.stderr.write("Pass --dry-run, or --url with the staging spike Worker's address.\n");
        return 2;
    }
    const duels = Number(flag(args, "duels") ?? (dryRun ? "10" : "50"));
    const parallel = Number(flag(args, "parallel") ?? "5");
    const questions = Number(flag(args, "questions") ?? "20");
    const answerMs = Number(flag(args, "answer-ms") ?? "1200");
    const stop = dryRun ? await localSpike() : () => undefined;
    try {
        const here = dryRun ? { colo: "local", loc: "local" } : await placement(url);
        const tag = `l${Date.now().toString(36)}`;
        const plans = Array.from({ length: duels }, (_, index): DuelPlan => ({
            url,
            variant: "alarm",
            id: `${tag}-${index}`,
            questions,
            answerMs: dryRun ? Math.min(answerMs, 100) : answerMs,
            pings: 5,
        }));
        const runs = await runMany(plans, parallel);
        const answers = runs.flatMap((run) => run.answerRtts);
        const pings = runs.flatMap((run) => run.pingRtts);
        const report = {
            url,
            dryRun,
            at: new Date().toISOString(),
            client: here,
            duels: runs.length,
            finished: runs.filter((run) => run.ok).length,
            answerMs: {
                p50: round(percentile(answers, 50)),
                p95: round(percentile(answers, 95)),
                max: round(percentile(answers, 100)),
                samples: answers.length,
            },
            edgePingMs: {
                p50: round(percentile(pings, 50)),
                p95: round(percentile(pings, 95)),
                samples: pings.length,
            },
            ingressColos: counts(runs.map((run) => run.colo)),
            objectColos: counts(runs.map((run) => run.objectColo)),
            errors: runs.flatMap((run) => (run.error ? [run.error] : [])),
        };
        process.stdout.write(`${JSON.stringify(report, null, 4)}\n`);
        const out =
            flag(args, "out") ??
            join(import.meta.dirname, "..", ".tmp", "spike", `latency-${tag}.json`);
        mkdirSync(join(out, ".."), { recursive: true });
        writeFileSync(out, JSON.stringify({ ...report, runs }, null, 4));
        process.stdout.write(`Results in ${out}\n`);
        return report.finished === report.duels ? 0 : 1;
    } finally {
        stop();
    }
}

if (import.meta.main) {
    process.exit(await main(process.argv.slice(2)));
}
