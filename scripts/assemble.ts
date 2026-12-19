// `pnpm build:assets`: builds the site, the admin console and the web player, and puts them
// where the Worker serves them: the site at the root of apps/worker/public, the web player under
// /play and the admin console under /admin (served only on the admin host).
// `node scripts/assemble.ts play` rebuilds only the web player, for the e2e suites.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const PUBLIC = join(ROOT, "apps/worker/public");

function run(args: string[]): void {
    execFileSync("pnpm", args, { cwd: ROOT, stdio: "inherit" });
}

if (process.argv[2] === "play") {
    run(["--filter", "app", "export:web"]);
    rmSync(join(PUBLIC, "play"), { recursive: true, force: true });
    mkdirSync(PUBLIC, { recursive: true });
    cpSync(join(ROOT, "apps/app/dist/web"), join(PUBLIC, "play"), { recursive: true });
    process.stdout.write(`Assembled /play in ${PUBLIC}\n`);
} else {
    run(["--filter", "site", "build"]);
    run(["--filter", "admin", "build"]);
    run(["--filter", "app", "export:web"]);

    rmSync(PUBLIC, { recursive: true, force: true });
    mkdirSync(PUBLIC, { recursive: true });
    cpSync(join(ROOT, "apps/site/dist"), PUBLIC, { recursive: true });
    cpSync(join(ROOT, "apps/app/dist/web"), join(PUBLIC, "play"), { recursive: true });
    cpSync(join(ROOT, "apps/admin/dist"), join(PUBLIC, "admin"), { recursive: true });
    process.stdout.write(`Assembled the site, /play and /admin in ${PUBLIC}\n`);
}
