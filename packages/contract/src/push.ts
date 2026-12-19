import { z } from "zod";

/**
 * Push notifications (product.md 4.2). Each category can be turned off in Settings except the
 * trial reminder while trialling. Challenges and friend requests are transactional; the rest
 * share a cap of two a day. Every push carries the app path it opens.
 */
export const PushCategory = z.enum([
    "challenge",
    "friend",
    "streak",
    "daily",
    "leagueEnding",
    "leagueResult",
    "report",
    "trial",
]);
export type PushCategory = z.infer<typeof PushCategory>;

export const TRANSACTIONAL: readonly PushCategory[] = ["challenge", "friend"];

/** Non-transactional pushes a player gets at most in one local day. */
export const DAILY_PUSH_CAP = 2;

/** The `data` on every push: what it is about and the link it opens, such as `rally:///league`. */
export const PushData = z.object({
    category: PushCategory,
    url: z
        .string()
        .regex(/^[a-z][a-z0-9+.-]*:\/\/\//)
        .max(512),
});
export type PushData = z.infer<typeof PushData>;
