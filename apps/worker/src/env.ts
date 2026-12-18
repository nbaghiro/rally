import type { Duel } from "./duel.ts";
import type { Player } from "./player.ts";
import type { Queue } from "./queue.ts";
import type { Room } from "./room.ts";
import type { ConfigVars } from "./config.ts";

/** The Worker's bindings from wrangler.jsonc, plus its vars and secrets. */
export type Env = ConfigVars & {
    PLAYER: DurableObjectNamespace<Player>;
    QUEUE: DurableObjectNamespace<Queue>;
    DUEL: DurableObjectNamespace<Duel>;
    ROOM: DurableObjectNamespace<Room>;
    HYPERDRIVE: Hyperdrive;
    LOGS: R2Bucket;
    ASSETS: Fetcher;
};
