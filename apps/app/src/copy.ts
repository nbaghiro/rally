/**
 * Every string the app shows, a section per screen. Plain, warm and specific, in sentence case,
 * with no em dashes. copy.test.ts checks the rules that can be checked.
 */
export const copy = {
    app: {
        name: "Rally",
    },
    welcome: {
        title: "Rally",
        line: "Live mental-maths duels with a rating for each mode.",
        markLabel: "Rally",
    },
    notFound: {
        title: "Page not found",
        body: "This link doesn't open anything in Rally.",
        action: "Go to the start",
    },
} as const;
