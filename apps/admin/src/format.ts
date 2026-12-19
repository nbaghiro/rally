import type { PlayerCard } from "@rally/contract/primitives";

import { ApiError } from "./api.ts";
import { COPY } from "./copy.ts";

// How the console writes times, durations, ratings and errors.

const DATE_TIME = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
});
const DATE = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
});

export function when(iso: string | null): string {
    return iso ? DATE_TIME.format(new Date(iso)) : COPY.common.never;
}

/** A `YYYY-MM-DD` calendar date, read as that date wherever the console runs. */
export function day(value: string): string {
    return DATE.format(new Date(`${value}T00:00:00Z`));
}

/** 1234 ms as `1.23 s`, under a second as `840 ms`. */
export function ms(value: number | null): string {
    if (value === null) return "–";
    if (Math.abs(value) < 1000) return `${Math.round(value)} ms`;
    return `${(value / 1000).toFixed(2)} s`;
}

/** Hours and minutes from now to `iso`, negative once it has passed: `5 h 20 min`. */
export function until(iso: string, now = Date.now()): { text: string; past: boolean } {
    const diff = Date.parse(iso) - now;
    const minutes = Math.round(Math.abs(diff) / 60_000);
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    const text = h > 0 ? `${h} h ${m} min` : `${m} min`;
    return { text, past: diff < 0 };
}

export function rating(value: number | null): string {
    return value === null ? "–" : String(Math.round(value));
}

export function change(before: number | null, after: number | null): string {
    if (before === null || after === null) return "–";
    const d = Math.round(after - before);
    return d > 0 ? `+${d}` : d < 0 ? `−${Math.abs(d)}` : "0";
}

export function decimal(value: number | null, places = 2): string {
    return value === null ? "–" : value.toFixed(places);
}

export function name(card: PlayerCard | null, ghost = false): string {
    if (!card) return ghost ? COPY.common.ghost : COPY.common.pace;
    return card.username ? `@${card.username}` : COPY.common.deleted;
}

export function result(value: 1 | 0.5 | 0 | null): string {
    if (value === 1) return COPY.results.won;
    if (value === 0.5) return COPY.results.drew;
    if (value === 0) return COPY.results.lost;
    return COPY.results.none;
}

export function errorText(error: unknown): string {
    if (!(error instanceof ApiError)) return COPY.errors.other;
    if (error.code === "network") return COPY.errors.network;
    if (error.code === "unauthorized") return COPY.errors.unauthorized;
    if (error.code === "forbidden") return COPY.errors.forbidden;
    if (error.code === "not_found") return COPY.errors.not_found;
    if (error.code === "conflict") return COPY.errors.conflict;
    if (error.code === "bad_request") return COPY.errors.bad_request;
    if (error.code === "bad_reply") return COPY.errors.bad_reply;
    return COPY.errors.other;
}
