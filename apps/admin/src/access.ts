import { AccessStandInToken } from "@rally/contract/admin";

// Deployed, Cloudflare Access signs staff in before the console loads and adds its JWT to every
// request, so the console holds no token. With the stand-ins on, the console asks the fakes'
// Access issuer for one and keeps it for the tab's lifetime.

const KEY = "rally.admin.access";

/** Where the console reaches the fakes' Access stand-in; Vite forwards it to 9509. */
export const STAND_IN_PATH = "/access/token";

function storage(): Storage | null {
    try {
        return typeof sessionStorage === "undefined" ? null : sessionStorage;
    } catch {
        return null;
    }
}

export function accessToken(): string | null {
    return storage()?.getItem(KEY) ?? null;
}

export function forgetAccess(): void {
    storage()?.removeItem(KEY);
}

export type StandInResult = { ok: true } | { ok: false; reason: "refused" | "network" };

/** Signs in through the local Access stand-in as `email`. The Worker still checks `staff`. */
export async function signInStandIn(
    email: string,
    fetcher: typeof fetch = fetch,
): Promise<StandInResult> {
    try {
        const reply = await fetcher(STAND_IN_PATH, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ email: email.trim().toLowerCase() }),
        });
        if (!reply.ok) return { ok: false, reason: "refused" };
        const parsed = AccessStandInToken.safeParse(await reply.json());
        if (!parsed.success) return { ok: false, reason: "refused" };
        storage()?.setItem(KEY, parsed.data.token);
        return { ok: true };
    } catch {
        return { ok: false, reason: "network" };
    }
}
