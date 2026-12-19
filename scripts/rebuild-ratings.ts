// `pnpm db:rebuild-ratings`: recomputes the `ratings` cache from `seats` and `audits` and
// compares it with the table. Exits 1 if they differ. With `--write`, replaces the table with
// the rebuilt rows in one transaction.
import { parseArgs } from "node:util";

import { databaseUrl } from "@rally/db/connection";
import { pgDriver, type Driver } from "@rally/db/driver";
import { ratingMismatches, rebuildRatings, type Mismatch } from "@rally/db/ratings";

export function describe(mismatch: Mismatch): string {
    const show = (side: Mismatch["stored"]) =>
        side === null
            ? "none"
            : `${side.rating.toFixed(2)} ±${side.deviation.toFixed(2)} σ${side.volatility.toFixed(5)} at ${side.playedAt}`;
    return `${mismatch.playerId} ${mismatch.mode}: stored ${show(mismatch.stored)}, rebuilt ${show(mismatch.rebuilt)}`;
}

export async function rebuild(db: Driver, write: boolean): Promise<Mismatch[]> {
    const found = await ratingMismatches(db);
    if (write && found.length > 0) await db.transaction(rebuildRatings());
    return found;
}

if (import.meta.main) {
    const { values } = parseArgs({ options: { write: { type: "boolean", default: false } } });
    const db = pgDriver(databaseUrl(process.env.DATABASE_URL));
    const found = await rebuild(db, values.write);
    if (found.length === 0) {
        process.stdout.write("Ratings: the table matches seats and audits.\n");
    } else {
        process.stdout.write(`${found.map(describe).join("\n")}\n`);
        if (values.write) {
            process.stdout.write(`Rewrote ratings: ${found.length} rows were out of step.\n`);
        } else {
            process.stderr.write(
                `${found.length} rows differ. Run with --write to replace them with the rebuilt values.\n`,
            );
            process.exit(1);
        }
    }
}
