// Reading values out of driver rows. `pg` and Neon's HTTP driver agree on most types, but times
// can arrive as a Date or as text, so every read goes through these and fails loudly on a
// shape it doesn't expect.

export type Row = Record<string, unknown>;

export function text(row: Row, key: string): string {
    const value = row[key];
    if (typeof value !== "string") throw new Error(`Expected text in ${key}`);
    return value;
}

export function maybeText(row: Row, key: string): string | null {
    return row[key] === null || row[key] === undefined ? null : text(row, key);
}

export function num(row: Row, key: string): number {
    const value = row[key];
    const parsed = typeof value === "string" ? Number(value) : value;
    if (typeof parsed !== "number" || Number.isNaN(parsed)) {
        throw new Error(`Expected a number in ${key}`);
    }
    return parsed;
}

export function maybeNum(row: Row, key: string): number | null {
    return row[key] === null || row[key] === undefined ? null : num(row, key);
}

export function bool(row: Row, key: string): boolean {
    const value = row[key];
    if (value === "t" || value === "true") return true;
    if (value === "f" || value === "false") return false;
    if (typeof value !== "boolean") throw new Error(`Expected a boolean in ${key}`);
    return value;
}

/** A timestamptz as an ISO 8601 string in UTC. */
export function time(row: Row, key: string): string {
    const value = row[key];
    if (value instanceof Date) return value.toISOString();
    if (typeof value === "string") return new Date(value).toISOString();
    throw new Error(`Expected a time in ${key}`);
}

export function maybeTime(row: Row, key: string): string | null {
    return row[key] === null || row[key] === undefined ? null : time(row, key);
}

/** A date column as `YYYY-MM-DD`. Dates are cast to text in SQL, so no timezone shifts them. */
export function day(row: Row, key: string): string {
    const value = text(row, key);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`Expected a date in ${key}`);
    return value;
}

export function json<T>(row: Row, key: string): T {
    const value = row[key];
    return (typeof value === "string" ? JSON.parse(value) : value) as T;
}

/** An array column of numbers that may hold nulls. */
export function numbers(row: Row, key: string): (number | null)[] {
    const value = row[key];
    if (value === null || value === undefined) return [];
    const list = typeof value === "string" ? parseArray(value) : value;
    if (!Array.isArray(list)) throw new Error(`Expected an array in ${key}`);
    return list.map((item: unknown) => (item === null ? null : Number(item)));
}

function parseArray(value: string): (string | null)[] {
    const inner = value.replace(/^\{|\}$/g, "");
    if (inner === "") return [];
    return inner.split(",").map((part) => (part === "NULL" ? null : part));
}
