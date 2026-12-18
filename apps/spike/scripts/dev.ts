// Starts the spike Worker with `wrangler dev` on 9512, inspector 9513, and stops instead of moving
// to other ports when either is taken.
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { join } from "node:path";

const HERE = join(import.meta.dirname, "..");
const PORTS = { spike: 9512, inspector: 9513 };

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

const child = spawn(
    "wrangler",
    ["dev", "--port", String(PORTS.spike), "--inspector-port", String(PORTS.inspector)],
    { cwd: HERE, stdio: "inherit" },
);
for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => child.kill(signal));
}
child.on("exit", (code) => process.exit(code ?? 0));
