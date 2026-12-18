import { Health } from "@rally/contract/health";

export type Status =
    { state: "loading" } | { state: "up"; standIns: boolean } | { state: "down"; message: string };

/** Reads the Worker's health route and says whether it's up and running with stand-ins. */
export async function readStatus(fetcher: typeof fetch = fetch): Promise<Status> {
    try {
        const reply = await fetcher("/v1/health");
        if (!reply.ok) return { state: "down", message: `The API answered ${reply.status}.` };
        const health = Health.safeParse(await reply.json());
        if (!health.success) return { state: "down", message: "The API sent an unexpected reply." };
        return { state: "up", standIns: health.data.standIns };
    } catch {
        return { state: "down", message: "The API could not be reached." };
    }
}
