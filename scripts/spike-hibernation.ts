// The hibernation spike: does a pending end alarm keep a duel object in memory, and what does a
// duel cost in billed GB-seconds? It runs bot duels against the spike Worker in two classes that
// differ only in that alarm, then a sweep of idle gaps to see when objects are evicted.
//
//   pnpm spike:hibernation --dry-run              local workerd (starts `pnpm spike` if needed),
//                                                 analytics answered by a stand-in
//   pnpm spike:hibernation --url <staging spike>  1,000 duels per class, then Cloudflare analytics
//                                                 (needs CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN)
//
// Options: --duels N per class, --parallel N, --gaps ms,ms,... --out file.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
    analyticsStandIn,
    DOLLARS_PER_MILLION_GB_S,
    namespaces,
    usage,
    type Analytics,
    type Usage,
} from "./cloudflare-analytics.ts";
import {
    flag,
    LOCAL_SPIKE_URL,
    localSpike,
    percentile,
    round,
    runMany,
    type DuelPlan,
    type DuelRun,
    type Variant,
} from "./spike-bots.ts";

export const CLASSES: Record<Variant, string> = { plain: "PlainDuel", alarm: "AlarmDuel" };
const SCRIPT = { local: "rally-spike", staging: "rally-spike-staging" };
const VARIANTS: Variant[] = ["plain", "alarm"];

export type Summary = {
    variant: Variant;
    gapMs: number;
    duels: number;
    finished: number;
    evicted: number;
    durationP50Ms: number;
    answerP50Ms: number;
    answerP95Ms: number;
    wakeP50Ms: number | null;
};

export function summarise(variant: Variant, gapMs: number, runs: DuelRun[]): Summary {
    const answers = runs.flatMap((run) => run.answerRtts);
    const wakes = runs.flatMap((run) => run.wakeRtts);
    return {
        variant,
        gapMs,
        duels: runs.length,
        finished: runs.filter((run) => run.ok).length,
        evicted: runs.filter((run) => run.constructionsAtEnd > 1).length,
        durationP50Ms: round(
            percentile(
                runs.map((run) => run.durationMs),
                50,
            ),
        ),
        answerP50Ms: round(percentile(answers, 50)),
        answerP95Ms: round(percentile(answers, 95)),
        wakeP50Ms: wakes.length > 0 ? round(percentile(wakes, 50)) : null,
    };
}

function plans(url: string, variant: Variant, count: number, gapMs: number, tag: string) {
    return Array.from({ length: count }, (_, index): DuelPlan => ({
        url,
        variant,
        id: `${tag}-${variant}-${gapMs}-${index}`,
        questions: 20,
        answerMs: gapMs > 0 ? 50 : 150,
        ...(gapMs > 0 ? { gapAfter: 3, gapMs } : {}),
    }));
}

function table(rows: Summary[]): string {
    const head =
        "class   gap ms  duels  finished  evicted  duel p50 ms  answer p50/p95 ms  wake p50 ms";
    const lines = rows.map((row) =>
        [
            CLASSES[row.variant].padEnd(10),
            String(row.gapMs).padStart(6),
            String(row.duels).padStart(6),
            String(row.finished).padStart(9),
            String(row.evicted).padStart(8),
            String(row.durationP50Ms).padStart(12),
            `${row.answerP50Ms}/${row.answerP95Ms}`.padStart(18),
            String(row.wakeP50Ms ?? "-").padStart(12),
        ].join(" "),
    );
    return [head, ...lines].join("\n");
}

async function main(args: string[]): Promise<number> {
    const dryRun = args.includes("--dry-run");
    const url = flag(args, "url") ?? (dryRun ? LOCAL_SPIKE_URL : undefined);
    if (!url) {
        process.stderr.write("Pass --dry-run, or --url with the staging spike Worker's address.\n");
        return 2;
    }
    const account = process.env.CLOUDFLARE_ACCOUNT_ID;
    const token = process.env.CLOUDFLARE_API_TOKEN;
    if (!dryRun && (!account || !token)) {
        process.stderr.write("CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are needed.\n");
        return 2;
    }
    const duels = Number(flag(args, "duels") ?? (dryRun ? "100" : "1000"));
    const parallel = Number(flag(args, "parallel") ?? (dryRun ? "25" : "50"));
    const gaps = (flag(args, "gaps") ?? (dryRun ? "5000,9000,12000,25000" : "5000,12000,25000"))
        .split(",")
        .map(Number);
    const perGap = Number(flag(args, "per-gap") ?? "4");
    const stop = dryRun ? await localSpike() : () => undefined;
    const tag = `h${Date.now().toString(36)}`;
    const window = { start: new Date(Date.now() - 60_000), end: new Date() };
    try {
        process.stdout.write(`Short duels: ${duels} per class against ${url}\n`);
        const short: Summary[] = [];
        const allRuns = new Map<Variant, DuelRun[]>();
        for (const variant of VARIANTS) {
            const runs = await runMany(plans(url, variant, duels, 0, tag), parallel);
            allRuns.set(variant, runs);
            short.push(summarise(variant, 0, runs));
        }
        process.stdout.write(`${table(short)}\n\nIdle gaps after the third answer:\n`);
        const sweep: Summary[] = [];
        for (const gap of gaps) {
            const batch = VARIANTS.flatMap((variant) => plans(url, variant, perGap, gap, tag));
            const runs = await runMany(batch, batch.length);
            for (const variant of VARIANTS) {
                const mine = runs.filter((run) => run.variant === variant);
                allRuns.get(variant)?.push(...mine);
                sweep.push(summarise(variant, gap, mine));
            }
        }
        process.stdout.write(`${table(sweep)}\n\n`);

        // Analytics lag by a few minutes on Cloudflare; the stand-in answers at once.
        window.end = new Date(Date.now() + 60_000);
        let analytics: Analytics;
        if (dryRun) {
            const perClass = new Map(
                VARIANTS.map((variant) => {
                    const runs = allRuns.get(variant) ?? [];
                    const active = runs.reduce((sum, run) => sum + run.durationMs, 0);
                    const messages = runs.reduce((sum, run) => sum + run.answerRtts.length, 0);
                    return [
                        CLASSES[variant],
                        { activeMicros: active * 1000, cpuMicros: messages * 200, messages },
                    ];
                }),
            );
            analytics = {
                account: "stand-in",
                token: "stand-in",
                fetch: analyticsStandIn(SCRIPT.local, perClass),
            };
        } else {
            process.stdout.write("Waiting 5 minutes for Cloudflare's analytics to catch up.\n");
            await new Promise((resolve) => setTimeout(resolve, 5 * 60_000));
            analytics = { account: account ?? "", token: token ?? "", fetch };
        }
        const ids = await namespaces(analytics, dryRun ? SCRIPT.local : SCRIPT.staging);
        const billed: (Usage & { perDuelGbS: number; dollarsPer100kDuels: number })[] = [];
        for (const variant of VARIANTS) {
            const name = CLASSES[variant];
            const id = ids.get(name);
            if (!id) throw new Error(`No namespace for ${name}. Is the spike Worker deployed?`);
            const used = await usage(analytics, id, name, window);
            const perDuelGbS = used.gbSeconds / Math.max(1, allRuns.get(variant)?.length ?? 0);
            billed.push({
                ...used,
                perDuelGbS,
                dollarsPer100kDuels: (perDuelGbS * 100_000 * DOLLARS_PER_MILLION_GB_S) / 1e6,
            });
        }
        const label = dryRun ? "stand-in analytics from local wall clocks, not billing" : "billed";
        process.stdout.write(`GB-seconds per duel (${label}):\n`);
        for (const row of billed) {
            process.stdout.write(
                `${row.className.padEnd(10)} ${round(row.gbSeconds)} GB-s in all, ` +
                    `${row.perDuelGbS.toFixed(4)} per duel, ` +
                    `$${row.dollarsPer100kDuels.toFixed(2)} per 100k duels\n`,
            );
        }
        const out =
            flag(args, "out") ??
            join(import.meta.dirname, "..", ".tmp", "spike", `hibernation-${tag}.json`);
        mkdirSync(join(out, ".."), { recursive: true });
        writeFileSync(out, JSON.stringify({ url, dryRun, short, sweep, billed }, null, 4));
        process.stdout.write(`\nResults in ${out}\n`);
        const failed = [...short, ...sweep].some((row) => row.finished !== row.duels);
        return failed ? 1 : 0;
    } finally {
        stop();
    }
}

if (import.meta.main) {
    process.exit(await main(process.argv.slice(2)));
}
