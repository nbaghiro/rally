// The demo accounts `pnpm db:seed` creates, for local development, the e2e suites and the store
// review. Emails live in Neon Auth, never in our tables; with stand-ins on, the Worker's stand-in
// auth signs these addresses in as these ids. Addresses use the reserved `.test` domain.

export type DemoAccount = {
    id: string;
    email: string;
    username: string;
    /** What the account shows, for whoever signs in with it. */
    shows: string;
};

export const DEMO_ACCOUNTS = {
    amara: {
        id: "0193f0a0-0000-7000-8000-000000000001",
        email: "amara@rally.test",
        username: "amara_o",
        shows: "The account in the design: Gold in Sprint, a long streak, friends and a league.",
    },
    priya: {
        id: "0193f0a0-0000-7000-8000-000000000002",
        email: "priya@rally.test",
        username: "priya.v",
        shows: "Amara's friend and rival, with recorded runs in the ghost pool.",
    },
    newcomer: {
        id: "0193f0a0-0000-7000-8000-000000000003",
        email: "new@rally.test",
        username: "new_player",
        shows: "A new account with no rated games, so every rating shows as provisional.",
    },
    pro: {
        id: "0193f0a0-0000-7000-8000-000000000004",
        email: "pro@rally.test",
        username: "lena.m",
        shows: "Pro on the yearly plan, renewing.",
    },
    trial: {
        id: "0193f0a0-0000-7000-8000-000000000005",
        email: "trial@rally.test",
        username: "tomasz.r",
        shows: "Three days into the 7-day Pro trial.",
    },
    held: {
        id: "0193f0a0-0000-7000-8000-000000000006",
        email: "held@rally.test",
        username: "quickfingers",
        shows: "On a fair-play hold, waiting in the review queue with an open report.",
    },
    teen: {
        id: "0193f0a0-0000-7000-8000-000000000007",
        email: "teen@rally.test",
        username: "sam_okafor",
        shows: "A 15-year-old: challenges from friends only and not findable by username.",
    },
    leaving: {
        id: "0193f0a0-0000-7000-8000-000000000008",
        email: "leaving@rally.test",
        username: "olek",
        shows: "Asked to delete the account 10 days ago; signing in cancels it.",
    },
    review: {
        id: "0193f0a0-0000-7000-8000-000000000009",
        email: "review@rally.test",
        username: "store_review",
        shows: "For App Store and Play review: placed in every mode, friends, a league, no Pro.",
    },
} as const satisfies Record<string, DemoAccount>;

/** A guest with one unrated ghost duel, to try saving a rating and the merge. */
export const DEMO_GUEST_ID = "0193f0a0-0000-7000-8000-0000000000f1";

/** One person per role, signed in through the Cloudflare Access stand-in. */
export const DEMO_STAFF = [
    { email: "support@rally.test", role: "support" },
    { email: "moderator@rally.test", role: "moderator" },
    { email: "reviewer@rally.test", role: "reviewer" },
    { email: "admin@rally.test", role: "admin" },
] as const;
