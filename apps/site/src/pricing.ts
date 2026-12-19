/**
 * The pricing section's content: what's free, what Pro adds and the US list prices, from the
 * rules package and the room sizes in the contract. Pro lists only what the app sells today.
 */
import { ROOM_SIZE_FREE, ROOM_SIZE_PRO } from "@rally/contract/room";
import {
    LIST_PRICE_CENTS,
    PLANS,
    type ProPlan,
    TRIAL_DAYS,
    usd,
    yearlyPerMonthCents,
} from "@rally/rules/plans";

export const FREE = [
    "Sprint, Reach and Recall, rated and unrated, with no daily limit",
    "The daily puzzle and the weekly league",
    `Friends, and rooms for up to ${ROOM_SIZE_FREE} players`,
    "The result screen with time per question and the rating maths",
    "Streak freezes, earned by playing",
];

export const PRO = [
    "Full results and trends for every past duel",
    "The archive of every past daily",
    `Rooms for up to ${ROOM_SIZE_PRO} players with custom settings`,
];

export type PlanView = { plan: ProPlan; label: string; price: string; per: string };

export function planViews(): PlanView[] {
    return PLANS.map((plan) =>
        plan === "yearly"
            ? {
                  plan,
                  label: "Yearly",
                  price: usd(LIST_PRICE_CENTS.yearly),
                  per: `per year, about ${usd(yearlyPerMonthCents())} a month`,
              }
            : { plan, label: "Monthly", price: usd(LIST_PRICE_CENTS.monthly), per: "per month" },
    );
}

export const TRIAL = `${TRIAL_DAYS}-day free trial, started from inside the app when you choose. Cancel in your store settings.`;

export const PRICE_NOTE =
    "Prices are in US dollars. The App Store and Google Play show the price for your country before you pay.";
