// The device relay on 9515, started by apps/app/maestro/run.sh for one Maestro run. Flows can only
// make HTTP calls, so the relay does the two things that need the host's tools:
//
//   GET  /push/count                      how many messages the fakes' push sink holds now
//   POST /push   { after }                waits up to 10 s for a message past `after`, then
//                                        delivers it: `xcrun simctl push` to the simulator, or the
//                                        push's deep link through `adb shell am start` on Android
//   POST /network { online }             Android only: airplane mode and the adb reverse of the
//                                        Worker's port together, so the app is really offline
//   POST /record { name, seconds }        starts recording the screen for `seconds` into
//                                        .tmp/motion/<platform>/ and answers at once
//
// It serves only the device and platform it was started for, and only on 127.0.0.1.
import { execFile, spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

export const RELAY_PORT = 9515;
const ROOT = join(import.meta.dirname, "..");
const FAKES = process.env.FAKES_URL ?? "http://localhost:9509";
const ADB = join(process.env.HOME ?? "", "Library/Android/sdk/platform-tools/adb");
const run = promisify(execFile);

export type Platform = "ios" | "android";
export type SentPush = { to: string; title?: string; body?: string; data?: unknown };

/** The APNs payload `xcrun simctl push` delivers. expo-notifications reads its data from `body`. */
export function apnsPayload(push: SentPush, bundleId: string): Record<string, unknown> {
    return {
        "Simulator Target Bundle": bundleId,
        aps: { alert: { title: push.title ?? "", body: push.body ?? "" }, sound: "default" },
        body: push.data ?? {},
    };
}

/** The deep link a push opens, from its data, or null when it has none. */
export function pushUrl(push: SentPush): string | null {
    const data = push.data;
    if (typeof data !== "object" || data === null || !("url" in data)) return null;
    return typeof data.url === "string" ? data.url : null;
}

/** A recording name: letters, digits and dashes only, so it can't leave .tmp/motion. */
export function recordingName(name: unknown): string {
    if (typeof name !== "string" || !/^[a-z0-9-]{1,60}$/.test(name)) {
        throw new Error("name must be 1 to 60 lower-case letters, digits or dashes");
    }
    return name;
}

async function sent(): Promise<SentPush[]> {
    const reply = await fetch(`${FAKES}/push/test/sent`);
    if (!reply.ok) throw new Error(`The fakes on ${FAKES} answered ${reply.status}.`);
    return ((await reply.json()) as { sent: SentPush[] }).sent;
}

async function deliver(platform: Platform, device: string, bundleId: string, push: SentPush) {
    if (platform === "ios") {
        const dir = join(tmpdir(), `rally-push-${process.pid}`);
        mkdirSync(dir, { recursive: true });
        const file = join(dir, "push.json");
        writeFileSync(file, JSON.stringify(apnsPayload(push, bundleId)));
        await run("xcrun", ["simctl", "push", device, bundleId, file]);
        rmSync(dir, { recursive: true, force: true });
        return;
    }
    const url = pushUrl(push);
    if (!url) throw new Error("The push has no deep link to open.");
    const args = ["-s", device, "shell", "am", "start", "-a", "android.intent.action.VIEW"];
    await run(ADB, [...args, "-d", `'${url}'`, bundleId]);
}

const WORKER_PORT = 9501;

/** Takes the emulator offline or back: airplane mode alone leaves adb's reverse tunnel working. */
async function network(device: string, online: boolean) {
    const mode = online ? "disable" : "enable";
    await run(ADB, ["-s", device, "shell", "cmd", "connectivity", "airplane-mode", mode]);
    const port = `tcp:${WORKER_PORT}`;
    if (online) await run(ADB, ["-s", device, "reverse", port, port]);
    else await run(ADB, ["-s", device, "reverse", "--remove", port]).catch(() => undefined);
}

async function record(platform: Platform, device: string, name: string, seconds: number) {
    const dir = join(ROOT, ".tmp/motion", platform);
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${name}.mp4`);
    if (platform === "ios") {
        const child = spawn("xcrun", ["simctl", "io", device, "recordVideo", "--force", file], {
            stdio: "ignore",
        });
        await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
        child.kill("SIGINT");
        await new Promise((resolve) => child.once("exit", resolve));
        return file;
    }
    const remote = `/sdcard/rally-${name}.mp4`;
    await run(ADB, ["-s", device, "shell", "screenrecord", "--time-limit", `${seconds}`, remote]);
    await run(ADB, ["-s", device, "pull", remote, file]);
    await run(ADB, ["-s", device, "shell", "rm", "-f", remote]);
    return file;
}

async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const text = Buffer.concat(chunks).toString("utf8");
    return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

function serve(platform: Platform, device: string, bundleId: string, port: number): void {
    const server = createServer((request, response) => {
        const url = new URL(request.url ?? "/", `http://localhost:${port}`);
        const send = (status: number, body: unknown) => {
            response.writeHead(status, { "content-type": "application/json" });
            response.end(JSON.stringify(body));
        };
        const handle = async () => {
            if (request.method === "GET" && url.pathname === "/health") {
                return send(200, { ok: true, platform, device });
            }
            if (request.method === "GET" && url.pathname === "/push/count") {
                return send(200, { count: (await sent()).length });
            }
            if (request.method === "POST" && url.pathname === "/push") {
                const body = await readJson(request);
                const after = Number(body.after ?? 0);
                const start = Date.now();
                while (Date.now() - start < 10_000) {
                    const all = await sent();
                    const push = all[all.length - 1];
                    if (all.length > after && push) {
                        await deliver(platform, device, bundleId, push);
                        return send(200, {
                            title: push.title ?? "",
                            url: pushUrl(push),
                            waitedMs: Date.now() - start,
                        });
                    }
                    await new Promise((resolve) => setTimeout(resolve, 250));
                }
                return send(404, { error: "No push reached the sink within 10 seconds." });
            }
            if (request.method === "POST" && url.pathname === "/network") {
                if (platform !== "android") return send(400, { error: "Android only." });
                const online = (await readJson(request)).online === true;
                await network(device, online);
                return send(200, { online });
            }
            if (request.method === "POST" && url.pathname === "/record") {
                const body = await readJson(request);
                const name = recordingName(body.name);
                const seconds = Math.min(30, Math.max(1, Number(body.seconds ?? 6)));
                record(platform, device, name, seconds).catch((error: unknown) => {
                    process.stderr.write(`Recording ${name} failed: ${String(error)}\n`);
                });
                return send(202, { name, seconds });
            }
            return send(404, { error: "No such route." });
        };
        handle().catch((error: unknown) =>
            send(400, { error: error instanceof Error ? error.message : String(error) }),
        );
    });
    server.once("error", (error) => {
        process.stderr.write(`The device relay couldn't start on ${port}: ${error.message}\n`);
        process.exit(1);
    });
    server.listen(port, "127.0.0.1", () => {
        process.stdout.write(`Device relay on http://localhost:${port} for ${platform}\n`);
    });
}

if (import.meta.main) {
    const [platform, device, bundleId] = process.argv.slice(2);
    if ((platform !== "ios" && platform !== "android") || !device || !bundleId) {
        process.stderr.write("Usage: node scripts/device-relay.ts ios|android DEVICE BUNDLE_ID\n");
        process.exit(1);
    }
    serve(platform, device, bundleId, RELAY_PORT);
}
