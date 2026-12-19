/**
 * Rally Pro's offer (product.md 5.5). The stores charge each region's own price through their
 * price tiers; these are the US list prices in cents, which the site shows when it has no
 * regional price, and the length of the free trial a player can start once.
 */

export const PLANS = ["yearly", "monthly"] as const;

export type ProPlan = (typeof PLANS)[number];

export const LIST_PRICE_CENTS: Readonly<Record<ProPlan, number>> = {
    yearly: 3_999,
    monthly: 599,
};

export const TRIAL_DAYS = 7;

/** A price in cents as US dollars, such as "$39.99". */
export function usd(cents: number): string {
    return `$${(cents / 100).toFixed(2)}`;
}

/** The yearly list price spread over 12 months, rounded down to the cent. */
export function yearlyPerMonthCents(): number {
    return Math.floor(LIST_PRICE_CENTS.yearly / 12);
}

/** What the yearly plan saves against 12 monthly payments, as a whole percentage. */
export function yearlySavingPercent(): number {
    const monthly = LIST_PRICE_CENTS.monthly * 12;
    return Math.floor(((monthly - LIST_PRICE_CENTS.yearly) / monthly) * 100);
}
