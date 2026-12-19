// Purchases from the RevenueCat webhook, Pro state from the `pro` view, and the push log that
// enforces the daily cap.
import type { Driver, Statement } from "./driver.ts";
import { bool, maybeText, maybeTime, num, text, time } from "./rows.ts";

export type Purchase = {
    /** RevenueCat's event id, so a repeated delivery is ignored. */
    id: string;
    playerId: string;
    type: string;
    product: string;
    store: string;
    expiresAt: string | null;
    at: string;
};

export function savePurchase(purchase: Purchase): Statement {
    return {
        text: `insert into purchases (id, player_id, type, product, store, expires_at, at)
            values ($1, $2, $3, $4, $5, $6, $7) on conflict (id) do nothing`,
        values: [
            purchase.id,
            purchase.playerId,
            purchase.type,
            purchase.product,
            purchase.store,
            purchase.expiresAt,
            purchase.at,
        ],
    };
}

/** Every purchase event of a player, oldest first, for the rules' full Pro state. */
export async function purchasesFor(db: Driver, playerId: string): Promise<Purchase[]> {
    const { rows } = await db.query({
        text: `select id, player_id, type, product, store, expires_at, at from purchases
            where player_id = $1 order by at, id`,
        values: [playerId],
    });
    return rows.map((row) => ({
        id: text(row, "id"),
        playerId: text(row, "player_id"),
        type: text(row, "type"),
        product: text(row, "product"),
        store: text(row, "store"),
        expiresAt: maybeTime(row, "expires_at"),
        at: time(row, "at"),
    }));
}

export type ProStatus = "none" | "trial" | "active" | "cancelled" | "grace" | "ended";

export type Pro = {
    pro: boolean;
    status: ProStatus;
    product: string | null;
    expiresAt: string | null;
    /** No purchase event yet, so the free trial can be offered. */
    trialAvailable: boolean;
};

export async function proFor(db: Driver, playerId: string): Promise<Pro> {
    const { rows } = await db.query({
        text: "select pro, status, product, expires_at from pro where player_id = $1",
        values: [playerId],
    });
    const row = rows[0];
    if (!row)
        return { pro: false, status: "none", product: null, expiresAt: null, trialAvailable: true };
    const pro = bool(row, "pro");
    return {
        pro,
        status: text(row, "status") as ProStatus,
        product: maybeText(row, "product"),
        expiresAt: pro ? maybeTime(row, "expires_at") : null,
        trialAvailable: false,
    };
}

export function recordPush(playerId: string, category: string, at: string): Statement {
    return {
        text: "insert into pushes (player_id, category, sent_at) values ($1, $2, $3)",
        values: [playerId, category, at],
    };
}

/** Pushes sent to a player since a time, for the two-a-day cap. */
export async function pushesSince(db: Driver, playerId: string, since: string): Promise<number> {
    const { rows } = await db.query({
        text: "select count(*)::integer as sent from pushes where player_id = $1 and sent_at >= $2",
        values: [playerId, since],
    });
    return rows[0] ? num(rows[0], "sent") : 0;
}

/** The push log is kept 30 days. */
export function purgePushes(now: string): Statement {
    return {
        text: "delete from pushes where sent_at < $1::timestamptz - interval '30 days'",
        values: [now],
    };
}

/** The categories of pushes sent to a player since a time, oldest first. */
export async function pushLog(
    db: Driver,
    playerId: string,
    since: string,
): Promise<{ category: string; sentAt: string }[]> {
    const { rows } = await db.query({
        text: `select category, sent_at from pushes where player_id = $1 and sent_at >= $2
            order by sent_at`,
        values: [playerId, since],
    });
    return rows.map((row) => ({ category: text(row, "category"), sentAt: time(row, "sent_at") }));
}

/** Players whose free trial ends in `[from, to)`, for the reminder two days before. */
export async function trialsEnding(
    db: Driver,
    from: string,
    to: string,
): Promise<{ playerId: string; expiresAt: string }[]> {
    const { rows } = await db.query({
        text: `select player_id, expires_at from pro
            where status = 'trial' and expires_at >= $1 and expires_at < $2`,
        values: [from, to],
    });
    return rows.map((row) => ({
        playerId: text(row, "player_id"),
        expiresAt: time(row, "expires_at"),
    }));
}

/** The product id of Pro given by staff as goodwill, stored like a store purchase. */
export const GRANT_PRODUCT = "rally_pro_grant";

/**
 * Pro granted from the admin: a purchase event from the `rally` store that ends at `expiresAt`.
 * Later store events for the player replace it, as any newer purchase event would.
 */
export function grantPro(input: { id: string; playerId: string; at: string; expiresAt: string }) {
    return savePurchase({
        id: `grant:${input.id}`,
        playerId: input.playerId,
        type: "initial_purchase",
        product: GRANT_PRODUCT,
        store: "rally",
        expiresAt: input.expiresAt,
        at: input.at,
    });
}
