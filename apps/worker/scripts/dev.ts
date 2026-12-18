// Starts `wrangler dev` on 9501 with the inspector on 9510. It stops instead of picking other
// ports when either is taken, writes .dev.vars from the example on the first run, and makes the
// assets folder that `pnpm build:assets` fills.
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";

const HERE = join(import.meta.dirname, "..");
const PORTS = { worker: 9501, inspector: 9510 };

function free(port: number): Promise<boolean> {
    return new Promise((resolve) => {
        const server = createServer();
        server.once("error", () => resolve(false));
        server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
    });
}

for (const [name, port] of Object.entries(PORTS)) {
    if (!(await free(port))) {
        process.stderr.write(`Port ${port} (${name}) is in use. Stop whatever holds it first.\n`);
        process.exit(1);
    }
}

if (!existsSync(join(HERE, ".dev.vars"))) {
    copyFileSync(join(HERE, ".dev.vars.example"), join(HERE, ".dev.vars"));
}
mkdirSync(join(HERE, "public"), { recursive: true });

const child = spawn(
    "wrangler",
    ["dev", "--port", String(PORTS.worker), "--inspector-port", String(PORTS.inspector)],
    { cwd: HERE, stdio: "inherit" },
);
for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => child.kill(signal));
}
child.on("exit", (code) => process.exit(code ?? 0));
