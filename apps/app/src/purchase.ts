import { useCallback, useEffect, useState } from "react";
import { Platform } from "react-native";
import Purchases, { PURCHASES_ERROR_CODE, type PurchasesPackage } from "react-native-purchases";

import type { ProView } from "@rally/contract/purchases";

import { api, credentials } from "./api.ts";
import { playerId } from "./session.ts";

/**
 * Pro purchases (product.md 5.5). The stores sell Pro through RevenueCat, whose app user id is
 * the player id; RevenueCat's webhook tells the Worker, and whether a player has Pro is always
 * read back from the Worker (`GET /v1/pro`), never from the store on the phone.
 *
 * Three layers stand behind one shape:
 * - `revenuecat`: the real SDK, with the platform's public SDK key in
 *   `EXPO_PUBLIC_REVENUECAT_IOS_KEY` or `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`.
 * - `stub`: development builds without a key. Buying posts to the fakes server, which sends the
 *   same webhook RevenueCat would, so the whole path runs with no store and no account.
 * - `unavailable`: the web player, and any build with neither, where buying isn't offered.
 */

export type Plan = "monthly" | "yearly";

export const PRODUCTS: Record<Plan, string> = {
    monthly: "rally_pro_monthly",
    yearly: "rally_pro_yearly",
};

/** RevenueCat's entitlement for Pro, set up in its dashboard with both products. */
export const ENTITLEMENT = "pro";

export type Offer = {
    plan: Plan;
    /** The store's price string in the player's currency, such as "$39.99". */
    price: string;
    /** True when this plan starts with the free week. */
    trial: boolean;
};

export type PurchaseResult = "bought" | "cancelled" | "failed";

export type PurchaseLayer = {
    kind: "revenuecat" | "stub" | "unavailable";
    offers: () => Promise<Offer[]>;
    buy: (plan: Plan, trial: boolean) => Promise<PurchaseResult>;
    restore: () => Promise<boolean>;
    /** Opens the store's own subscription page, where the player cancels or changes plan. */
    manageUrl: () => string | null;
};

function storeKey(): string | null {
    const key =
        Platform.OS === "ios"
            ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY
            : Platform.OS === "android"
              ? process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY
              : undefined;
    return key?.trim() || null;
}

const MANAGE_URL =
    Platform.OS === "ios"
        ? "https://apps.apple.com/account/subscriptions"
        : Platform.OS === "android"
          ? "https://play.google.com/store/account/subscriptions"
          : null;

function revenuecat(apiKey: string): PurchaseLayer {
    let configuredFor: string | null = null;
    const ready = async () => {
        const id = playerId();
        if (!id) throw new Error("No player to buy for.");
        if (configuredFor === null) {
            Purchases.configure({ apiKey, appUserID: id });
            configuredFor = id;
        } else if (configuredFor !== id) {
            await Purchases.logIn(id);
            configuredFor = id;
        }
    };
    const packages = async (): Promise<Map<Plan, PurchasesPackage>> => {
        await ready();
        const offering = (await Purchases.getOfferings()).current;
        const found = new Map<Plan, PurchasesPackage>();
        for (const pkg of offering?.availablePackages ?? []) {
            const plan = (Object.keys(PRODUCTS) as Plan[]).find((key) =>
                pkg.product.identifier.startsWith(PRODUCTS[key]),
            );
            if (plan) found.set(plan, pkg);
        }
        return found;
    };
    return {
        kind: "revenuecat",
        offers: async () =>
            [...(await packages())].map(([plan, pkg]) => ({
                plan,
                price: pkg.product.priceString,
                trial: pkg.product.introPrice?.price === 0,
            })),
        buy: async (plan) => {
            const pkg = (await packages()).get(plan);
            if (!pkg) return "failed";
            try {
                await Purchases.purchasePackage(pkg);
                return "bought";
            } catch (error) {
                const code = (error as { code?: string }).code;
                return code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR
                    ? "cancelled"
                    : "failed";
            }
        },
        restore: async () => {
            await ready();
            const info = await Purchases.restorePurchases();
            return info.entitlements.active[ENTITLEMENT] !== undefined;
        },
        manageUrl: () => MANAGE_URL,
    };
}

/** The listed prices, shown by the stub; the stores' own prices replace them in real builds. */
const STUB_PRICES: Record<Plan, string> = { monthly: "$5.99", yearly: "$39.99" };

function stub(fakesUrl: string): PurchaseLayer {
    return {
        kind: "stub",
        offers: async () => [
            { plan: "yearly", price: STUB_PRICES.yearly, trial: true },
            { plan: "monthly", price: STUB_PRICES.monthly, trial: true },
        ],
        buy: async (plan, trial) => {
            const id = playerId();
            if (!id) return "failed";
            const reply = await fetch(`${fakesUrl}/revenuecat/send`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                    type: "INITIAL_PURCHASE",
                    app_user_id: id,
                    product_id: PRODUCTS[plan],
                    store: Platform.OS === "android" ? "PLAY_STORE" : "APP_STORE",
                    trial,
                }),
            }).catch(() => null);
            return reply?.ok ? "bought" : "failed";
        },
        restore: async () => (await fetchPro())?.pro ?? false,
        manageUrl: () => null,
    };
}

const unavailable: PurchaseLayer = {
    kind: "unavailable",
    offers: async () => [],
    buy: async () => "failed",
    restore: async () => false,
    manageUrl: () => MANAGE_URL,
};

function pickLayer(): PurchaseLayer {
    if (Platform.OS === "web") return unavailable;
    const key = storeKey();
    if (key) return revenuecat(key);
    const fakes = process.env.EXPO_PUBLIC_FAKES_URL?.trim();
    if (__DEV__ && fakes) return stub(fakes.replace(/\/$/, ""));
    return unavailable;
}

export const purchases: PurchaseLayer = pickLayer();

/** Pro as the Worker computes it, or null for a guest or while offline. */
export async function fetchPro(): Promise<ProView | null> {
    if (credentials() !== "account") return null;
    try {
        return await api("GET /v1/pro");
    } catch {
        return null;
    }
}

/**
 * The player's Pro state for a screen, re-read after a purchase. Purchases land through the
 * webhook a moment after the store answers, so `refresh` polls briefly until the Worker agrees.
 */
export function usePro(): {
    pro: ProView | null;
    loading: boolean;
    refresh: (expectPro?: boolean) => Promise<void>;
} {
    const [pro, setPro] = useState<ProView | null>(null);
    const [loading, setLoading] = useState(true);
    const refresh = useCallback(async (expectPro = false) => {
        for (let attempt = 0; attempt < (expectPro ? 6 : 1); attempt++) {
            const next = await fetchPro();
            setPro(next);
            if (!expectPro || next?.pro) break;
            await new Promise((resolve) => setTimeout(resolve, 800));
        }
        setLoading(false);
    }, []);
    useEffect(() => {
        let live = true;
        fetchPro()
            .then((next) => {
                if (live) setPro(next);
            })
            .finally(() => {
                if (live) setLoading(false);
            });
        return () => {
            live = false;
        };
    }, []);
    return { pro, loading, refresh };
}
