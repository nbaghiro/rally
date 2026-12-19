// `pnpm e2e:purchase`: a store purchase turns Pro on and a refund turns it off (plan.md M6).
//
//   pnpm e2e:purchase --dry-run
//       Against the stand-ins. Starts the test stack (19501, fakes on 19509), makes one player per
//       store through the development route, has the fakes' RevenueCat send a sandbox purchase
//       and then a refund to the Worker's webhook, and reads `GET /v1/pro` after each.
//   pnpm e2e:purchase --store app_store|play_store
//       Against a Worker that a real RevenueCat project sends its webhook to (PURCHASE_WORKER_URL,
//       stand-ins off). The script signs in to the Rally account PURCHASE_EMAIL with the code that
//       arrives there, which you type here. You sign in to the same account in a development build
//       on the device, buy Pro with the store's sandbox tester, then refund it as the script says.
//
// Results print per step; the exit code is non-zero if any step failed.
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";

import { startStack, STACK } from "./stack.ts";

export const STORES = ["app_store", "play_store"] as const;
export type Store = (typeof STORES)[number];

type Pro = { pro: boolean; status: string; product: string | null };

export type Target = {
    api: string;
    jwt: string;
    store: Store;
    buy(): Promise<void>;
    refund(): Promise<void>;
    /** How long to wait for the webhook after each step. */
    waitMs: number;
};

export type Step = { name: string; ok: boolean; detail: string };

const POLL_MS = 1000;

export async function readPro(api: string, jwt: string): Promise<Pro> {
    const reply = await fetch(new URL("/v1/pro", api), {
        headers: { authorization: `Bearer ${jwt}` },
        signal: AbortSignal.timeout(10_000),
    });
    if (!reply.ok) throw new Error(`GET /v1/pro answered ${reply.status}.`);
    return (await reply.json()) as Pro;
}

async function until(
    api: string,
    jwt: string,
    want: boolean,
    ms: number,
): Promise<{ pro: Pro; waited: number }> {
    const started = Date.now();
    let pro = await readPro(api, jwt);
    while (pro.pro !== want && Date.now() - started < ms) {
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
        pro = await readPro(api, jwt);
    }
    return { pro, waited: Date.now() - started };
}

function described(pro: Pro): string {
    return `pro=${pro.pro}, status=${pro.status}, product=${pro.product ?? "none"}`;
}

/** Pro off, then on after the purchase, then off after the refund. */
export async function purchaseThenRefund(target: Target): Promise<Step[]> {
    const steps: Step[] = [];
    const before = await readPro(target.api, target.jwt);
    steps.push({
        name: "no Pro before buying",
        ok: !before.pro,
        detail: before.pro
            ? `${described(before)}: use an account that has never had Pro.`
            : described(before),
    });
    if (before.pro) return steps;

    await target.buy();
    const bought = await until(target.api, target.jwt, true, target.waitMs);
    steps.push({
        name: "Pro on after the purchase",
        ok: bought.pro.pro && (bought.pro.status === "active" || bought.pro.status === "trial"),
        detail: `${described(bought.pro)} after ${(bought.waited / 1000).toFixed(1)} s`,
    });
    if (!bought.pro.pro) return steps;

    await target.refund();
    const refunded = await until(target.api, target.jwt, false, target.waitMs);
    steps.push({
        name: "Pro off after the refund",
        ok: !refunded.pro.pro,
        detail: `${described(refunded.pro)} after ${(refunded.waited / 1000).toFixed(1)} s`,
    });
    return steps;
}

async function post(url: string, body: unknown): Promise<Record<string, unknown>> {
    const reply = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
    });
    const text = await reply.text();
    if (!reply.ok) throw new Error(`${new URL(url).pathname} answered ${reply.status}: ${text}`);
    return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

/** The fakes send what RevenueCat would; a refund arrives as a cancellation by support. */
export function fakeTarget(api: string, fakes: string, player: string, jwt: string, store: Store) {
    const send = async (type: string) => {
        const sent = await post(`${fakes}/revenuecat/send`, {
            type,
            app_user_id: player,
            product_id: "rally_pro_yearly",
            store: store === "play_store" ? "PLAY_STORE" : "APP_STORE",
        });
        const worker = sent.worker as { status?: number } | undefined;
        if (worker?.status !== 200) {
            throw new Error(`The Worker answered the webhook with ${JSON.stringify(worker)}.`);
        }
    };
    return {
        api,
        jwt,
        store,
        waitMs: 15_000,
        buy: () => send("INITIAL_PURCHASE"),
        refund: () => send("REFUND"),
    } satisfies Target;
}

const REFUND_HOW: Record<Store, string> = {
    app_store:
        "Refund the sandbox purchase with Apple's sandbox refund testing for the tester's account.",
    play_store:
        "Refund the test order in Play Console under Order management, or from the customer's " +
        "page in RevenueCat.",
};

async function signIn(api: string, email: string, ask: (q: string) => Promise<string>) {
    await post(new URL("/v1/auth/email/start", api).toString(), { email });
    const code = (await ask(`Type the 6-digit code sent to ${email}: `)).trim();
    const session = await post(new URL("/v1/auth/email/verify", api).toString(), { email, code });
    return { jwt: String(session.jwt), player: String(session.playerId) };
}

async function dryRun(): Promise<Step[]> {
    const stack = await startStack((line) => process.stdout.write(`${line}\n`));
    const fakes = `http://localhost:${STACK.fakes}`;
    try {
        const steps: Step[] = [];
        for (const store of STORES) {
            const made = await post(`${stack.url}/v1/dev/players`, {});
            const target = fakeTarget(
                stack.url,
                fakes,
                String(made.playerId),
                String(made.jwt),
                store,
            );
            for (const step of await purchaseThenRefund(target)) {
                steps.push({ ...step, name: `${store}: ${step.name}` });
            }
        }
        return steps;
    } finally {
        await stack.stop();
    }
}

async function realRun(store: Store): Promise<Step[]> {
    const api = process.env.PURCHASE_WORKER_URL?.trim();
    const email = process.env.PURCHASE_EMAIL?.trim();
    if (!api || !email) {
        throw new Error(
            "Set PURCHASE_WORKER_URL (the Worker RevenueCat sends its webhook to) and " +
                "PURCHASE_EMAIL (the Rally account signed in on the device).",
        );
    }
    const health = (await fetch(new URL("/v1/health", api)).then((r) => r.json())) as {
        standIns?: boolean;
    };
    if (health.standIns) throw new Error(`${api} runs with the stand-ins on; turn them off.`);
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    try {
        const { jwt } = await signIn(api, email, (q) => prompt.question(q));
        return await purchaseThenRefund({
            api,
            jwt,
            store,
            waitMs: 15 * 60_000,
            buy: async () => {
                await prompt.question(
                    `Sign in as ${email} in the development build, open Pro and buy it with the ` +
                        `${store === "app_store" ? "App Store" : "Google Play"} sandbox tester. ` +
                        "Press Return once the store says it's done. ",
                );
            },
            refund: async () => {
                await prompt.question(`${REFUND_HOW[store]} Press Return once it's refunded. `);
            },
        });
    } finally {
        prompt.close();
    }
}

async function main(): Promise<number> {
    const { values } = parseArgs({
        options: { "dry-run": { type: "boolean", default: false }, store: { type: "string" } },
    });
    const store = values.store ?? "app_store";
    if (!values["dry-run"] && !STORES.includes(store as Store)) {
        throw new Error(`--store must be one of ${STORES.join(", ")}.`);
    }
    const steps = values["dry-run"] ? await dryRun() : await realRun(store as Store);
    for (const step of steps) {
        process.stdout.write(`${step.ok ? "pass" : "fail"}  ${step.name}: ${step.detail}\n`);
    }
    const failed = steps.length === 0 || steps.some((step) => !step.ok);
    process.stdout.write(failed ? "The purchase check failed.\n" : "The purchase check passed.\n");
    return failed ? 1 : 0;
}

if (import.meta.main) {
    main().then(
        (code) => process.exit(code),
        (error: unknown) => {
            process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
            process.exit(1);
        },
    );
}
