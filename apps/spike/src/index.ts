// The throwaway Worker behind the M0-style spikes: bot duels with and without a pending end alarm,
// the match write from inside an object over both database drivers, the Neon Auth SDK under
// workerd, and jose's key rotation. Locally it also serves a Neon Auth stand-in under /neon.
import { driverName } from "@rally/db/driver";

import type { Env } from "./env.ts";
import { neonStandIn, STAND_IN_CODE } from "./neon.ts";
import { rotationCheck } from "./rotation.ts";
import { sdkCheck } from "./sdk.ts";

export { AlarmDuel, PlainDuel } from "./duel.ts";
export { Probe } from "./probe.ts";

const DUEL = /^\/duel\/(plain|alarm)\/([\w-]{1,64})$/;

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        const local = env.SPIKE_ENV === "local";
        if (url.pathname === "/health") {
            return Response.json({ ok: true, env: env.SPIKE_ENV ?? "unset" });
        }
        const duel = DUEL.exec(url.pathname);
        if (duel) {
            const namespace = duel[1] === "alarm" ? env.ALARM_DUEL : env.PLAIN_DUEL;
            const target = new URL(request.url);
            const colo = (request.cf as { colo?: string } | undefined)?.colo;
            target.searchParams.set("colo", local ? "local" : (colo ?? "unknown"));
            const stub = namespace.get(namespace.idFromName(duel[2] ?? "duel"));
            return stub.fetch(new Request(target, request));
        }
        if (url.pathname === "/db") {
            const runs = Math.min(500, Math.max(2, Number(url.searchParams.get("runs") ?? "50")));
            const driver = driverName(url.searchParams.get("driver") ?? undefined);
            const stub = env.PROBE.get(
                env.PROBE.idFromName(url.searchParams.get("object") ?? "probe"),
            );
            const started = performance.now();
            const result = await stub.run(driver, runs);
            return Response.json({ ...result, totalMs: performance.now() - started });
        }
        if (url.pathname === "/auth/rotation") return Response.json(await rotationCheck());
        if (!local) return Response.json({ code: "not_found" }, { status: 404 });
        if (url.pathname === "/auth/sdk") {
            const base = `${url.origin}/neon`;
            return Response.json(await sdkCheck(base, "sdk-check@rally.localhost", STAND_IN_CODE));
        }
        if (url.pathname.startsWith("/neon/")) {
            return neonStandIn(request, url.pathname.slice("/neon".length), new URL("/neon", url));
        }
        return Response.json({ code: "not_found" }, { status: 404 });
    },
} satisfies ExportedHandler<Env>;
