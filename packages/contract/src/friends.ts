import { z } from "zod";

import { IsoTime } from "./protocol.ts";
import { PlayerCard, PlayerId, Username } from "./primitives.ts";

/** Friends and blocks: `/v1/friends` and `/v1/blocks`. Online status arrives on the Player socket. */

export const MAX_FRIENDS = 500;

export const Friend = z.object({
    player: PlayerCard,
    streak: z.number().int().nonnegative(),
    since: IsoTime,
});
export type Friend = z.infer<typeof Friend>;

export const FriendRequest = z.object({
    player: PlayerCard,
    /** "in" when they asked you, "out" when you asked them. */
    direction: z.enum(["in", "out"]),
    askedAt: IsoTime,
});
export type FriendRequest = z.infer<typeof FriendRequest>;

/** `GET /v1/friends`. */
export const Friends = z.object({
    friends: z.array(Friend).max(MAX_FRIENDS),
    requests: z.array(FriendRequest),
});
export type Friends = z.infer<typeof Friends>;

/** `POST /v1/friends`: by exact username, from a profile link or a QR code. */
export const FriendAsk = z.union([
    z.object({ username: Username }),
    z.object({ playerId: PlayerId }),
]);
export type FriendAsk = z.infer<typeof FriendAsk>;

/** `POST /v1/friends/:playerId/accept`, and `DELETE /v1/friends/:playerId` to decline or remove. */
export const FriendReply = z.object({ friend: Friend });

/** `GET /v1/blocks`. */
export const Blocks = z.object({
    blocks: z.array(z.object({ player: PlayerCard, at: IsoTime })),
});

/** `POST /v1/blocks`. Blocking removes any friendship, and the other player isn't told. */
export const BlockAdd = z.object({ playerId: PlayerId });
