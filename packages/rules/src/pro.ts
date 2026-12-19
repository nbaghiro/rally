/**
 * Pro and the free trial, computed from a player's purchase events. The webhook stores
 * RevenueCat's events under these types: `trial` for an initial purchase in a trial period,
 * `initial_purchase`, `renewal` (a trial converting included), `product_change`,
 * `uncancellation`, `cancellation` (renewal turned off), `billing_issue` (with the end of the
 * store's grace period as `expiresAt`), `expiration` and `refund`.
 */

export const PURCHASE_TYPES = [
    "trial",
    "initial_purchase",
    "renewal",
    "product_change",
    "uncancellation",
    "cancellation",
    "billing_issue",
    "expiration",
    "refund",
] as const;

export type PurchaseType = (typeof PURCHASE_TYPES)[number];

export function isPurchaseType(value: string): value is PurchaseType {
    return (PURCHASE_TYPES as readonly string[]).includes(value);
}

export interface PurchaseEvent {
    type: PurchaseType;
    product: string;
    expiresAt: number | null;
    at: number;
}

export type ProStatus = "none" | "trial" | "active" | "cancelled" | "grace" | "ended";

export interface ProState {
    pro: boolean;
    status: ProStatus;
    product: string | null;
    /** When Pro ends unless renewed; the end of the grace period during a billing problem. */
    expiresAt: number | null;
    /** Whether the subscription will renew at `expiresAt`. */
    renews: boolean;
    /** The player has never had Pro or a trial, so "Try Pro free for 7 days" can be offered. */
    trialAvailable: boolean;
}

/** The player's Pro state at `now`, from their purchase events in any order. */
export function proState(events: readonly PurchaseEvent[], now: number): ProState {
    const sorted = events.filter((e) => e.at <= now).sort((a, b) => a.at - b.at);
    let status: ProStatus = "none";
    let product: string | null = null;
    let expiresAt: number | null = null;
    let subscribed = false;
    for (const event of sorted) {
        switch (event.type) {
            case "trial":
                status = "trial";
                break;
            case "initial_purchase":
            case "renewal":
            case "product_change":
            case "uncancellation":
                status = "active";
                break;
            case "cancellation":
                status = status === "none" || status === "ended" ? status : "cancelled";
                break;
            case "billing_issue":
                status = "grace";
                break;
            case "expiration":
            case "refund":
                status = "ended";
                break;
        }
        subscribed = true;
        product = event.product;
        if (event.expiresAt !== null) {
            expiresAt = event.expiresAt;
        }
    }
    const live = status !== "none" && status !== "ended";
    if (live && expiresAt !== null && now >= expiresAt) {
        status = "ended";
    }
    const pro = status !== "none" && status !== "ended";
    return {
        pro,
        status,
        product,
        expiresAt: pro ? expiresAt : null,
        renews: status === "trial" || status === "active",
        trialAvailable: !subscribed,
    };
}
