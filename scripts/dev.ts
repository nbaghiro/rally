// `pnpm dev`: the Worker on 9501, the site on 9500, the admin console on 9505 and the fakes on
// 9509, with each line prefixed by its name. Start Postgres and Mailpit first with
// `pnpm services:up`, and the app with `pnpm app`.
import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");

const SERVICES = [
    { name: "worker", colour: 33 },
    { name: "site", colour: 36 },
    { name: "admin", colour: 35 },
    { name: "fakes", colour: 32 },
] as const;

const children: ChildProcess[] = [];
let stopping = false;

function prefix(name: string, colour: number, chunk: Buffer, out: NodeJS.WriteStream): void {
    const label = `\u001b[${colour}m${name.padEnd(6)}\u001b[0m `;
    const lines = chunk.toString().split("\n");
    if (lines.at(-1) === "") lines.pop();
    out.write(lines.map((line) => label + line).join("\n") + "\n");
}

for (const { name, colour } of SERVICES) {
    const child = spawn("pnpm", ["--filter", name, "dev"], { cwd: ROOT, stdio: "pipe" });
    child.stdout?.on("data", (chunk: Buffer) => prefix(name, colour, chunk, process.stdout));
    child.stderr?.on("data", (chunk: Buffer) => prefix(name, colour, chunk, process.stderr));
    child.on("exit", (code) => {
        if (stopping) return;
        process.stderr.write(`${name} stopped (${code ?? "signal"}); stopping the rest.\n`);
        stop(code ?? 1);
    });
    children.push(child);
}

function stop(code: number): void {
    if (stopping) return;
    stopping = true;
    for (const child of children) if (child.exitCode === null) child.kill("SIGTERM");
    setTimeout(() => process.exit(code), 500);
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
