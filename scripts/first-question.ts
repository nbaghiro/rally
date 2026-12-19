// `pnpm measure:first-question [runs]`: times a first launch on Linework_Pixel, from launching a
// cleared app to the first question of the guest's first duel, against the dev Worker on 9501.
// It builds and measures a release build, which carries its compiled bundle the way a store build
// does, then puts the development build back. A release blocks plain HTTP, so the build gets a
// release manifest that allows it for the local Worker; the overlay lives in the generated
// android folder and is removed after the build. Maestro waits for the welcome screen's animation
// to settle before it taps, so the first question's time is launch to Play plus tap to question;
// the run's total with that wait is shown too. Maestro's polling makes each part run a little long.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const ANDROID = join(ROOT, "apps/app/android");
const APK = join(ANDROID, "app/build/outputs/apk");
const OVERLAY = join(ANDROID, "app/src/release");
const SDK = join(homedir(), "Library/Android/sdk");
const ADB = join(SDK, "platform-tools/adb");
const DEVICE = "emulator-5554";
const runs = Number(process.argv[2] ?? 3);

function median(values: number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2
        ? (sorted[mid] as number)
        : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

function logs(dir: string): string[] {
    const found: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) found.push(...logs(path));
        else if (entry.name === "maestro.log") found.push(path);
    }
    return found;
}

function install(apk: string): void {
    if (!existsSync(apk)) throw new Error(`${apk} doesn't exist; build it first.`);
    const result = spawnSync(ADB, ["-s", DEVICE, "install", "-r", apk], {
        stdio: ["ignore", "ignore", "inherit"],
    });
    if (result.status !== 0) throw new Error(`Couldn't install ${apk}.`);
}

function build(): void {
    const abi = spawnSync(ADB, ["-s", DEVICE, "shell", "getprop", "ro.product.cpu.abi"], {
        encoding: "utf8",
    }).stdout.trim();
    mkdirSync(OVERLAY, { recursive: true });
    writeFileSync(
        join(OVERLAY, "AndroidManifest.xml"),
        `<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">
    <application android:usesCleartextTraffic="true" tools:replace="android:usesCleartextTraffic" />
</manifest>
`,
    );
    try {
        const result = spawnSync(
            "./gradlew",
            ["assembleRelease", `-PreactNativeArchitectures=${abi || "arm64-v8a"}`, "-q"],
            { cwd: ANDROID, env: { ...process.env, ANDROID_HOME: SDK }, stdio: "inherit" },
        );
        if (result.status !== 0) throw new Error("The release build failed.");
    } finally {
        rmSync(OVERLAY, { recursive: true, force: true });
    }
}

const totals: number[] = [];
const launches: number[] = [];
const taps: number[] = [];
build();
install(join(APK, "release/app-release.apk"));
try {
    for (let run = 1; run <= runs; run++) {
        const result = spawnSync(
            join(ROOT, "apps/app/maestro/run.sh"),
            ["android", "measure/first-question.yaml"],
            { stdio: ["ignore", "ignore", "inherit"] },
        );
        if (result.status !== 0) throw new Error(`Run ${run} failed; see .tmp/maestro/android.`);
        const text = logs(join(ROOT, ".tmp/maestro/android/run"))
            .map((path) => readFileSync(path, "utf8"))
            .join("\n");
        const found = /first-question launch=(\d+) tap=(\d+) total=(\d+)/.exec(text);
        if (!found) throw new Error(`Run ${run} didn't log its times.`);
        launches.push(Number(found[1]));
        taps.push(Number(found[2]));
        totals.push(Number(found[1]) + Number(found[2]));
        process.stdout.write(
            `run ${run}: launch to Play ${found[1]} ms, tap to question ${found[2]} ms, ` +
                `first question ${Number(found[1]) + Number(found[2])} ms (with Maestro's wait ${found[3]} ms)\n`,
        );
    }
} finally {
    install(join(APK, "debug/app-debug.apk"));
}
process.stdout.write(
    `${runs} runs, medians: launch to Play ${median(launches)} ms, tap to question ` +
        `${median(taps)} ms, first question ${median(totals)} ms (budget 15000)\n`,
);
