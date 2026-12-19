// What a crash report may carry. The Worker, the app and the admin console all send errors to
// Sentry, and each passes the report through here first: no addresses, tokens, ids, usernames in
// paths, query strings, IPs, request headers or device names leave the machine that crashed.

const EMAIL = /[^\s@"'<>/]+@[^\s@"'<>]+\.[a-z]{2,}/gi;
const JWT = /\beyJ[\w-]+\.[\w-]+\.[\w-]*/g;
const BEARER = /\b(bearer|basic)\s+[\w.~+/=-]+/gi;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const PUSH_TOKEN = /Expo(?:nent)?PushToken\[[^\]]*\]/g;
const IP = /\b\d{1,3}(?:\.\d{1,3}){3}\b/g;
const SECRETISH = /\b(?:re|sk|pk|rk|appl|goog)_[A-Za-z0-9]{8,}\b/g;
const QUERY = /(\b[a-z][a-z0-9+.-]*:\/\/[^\s?#"'<>]*)[?#][^\s"'<>]*/gi;
const PROFILE = /\/u\/[^/\s?#"'<>]+/g;
const ROOM = /\/(r|room)\/[A-Z2-9]{6}(?=[/\s?#"'<>]|$)/g;

/** Removes anything that could identify a player or unlock an account from a piece of text. */
export function scrub(text: string): string {
    return text
        .replace(QUERY, "$1")
        .replace(JWT, "[token]")
        .replace(BEARER, "$1 [token]")
        .replace(PUSH_TOKEN, "[push token]")
        .replace(EMAIL, "[email]")
        .replace(UUID, "[id]")
        .replace(SECRETISH, "[secret]")
        .replace(IP, "[ip]")
        .replace(PROFILE, "/u/[name]")
        .replace(ROOM, "/$1/[code]");
}

/** A URL's path with ids, usernames and room codes replaced, and never its query string. */
export function scrubPath(url: string): string {
    const parts = /^[a-z][a-z0-9+.-]*:\/\/[^/?#\s]+(\/[^?#\s]*)?(?:[?#]\S*)?$/i.exec(url.trim());
    if (!parts) return "[url]";
    return scrub(parts[1] ?? "/").replace(/\/[A-Z2-9]{6}(?=\/|$)/g, "/[code]");
}

// Keys whose values are personal wherever they appear in a report.
const DROP = new Set([
    "user",
    "cookies",
    "headers",
    "query_string",
    "env",
    "ip_address",
    "server_name",
    "email",
    "username",
]);

function clean(value: unknown, path: string[]): unknown {
    if (typeof value === "string") {
        return /^https?:\/\//i.test(value) ? scrubPath(value) : scrub(value);
    }
    if (Array.isArray(value)) return value.map((item) => clean(item, path));
    if (value === null || typeof value !== "object") return value;
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
        if (DROP.has(key)) continue;
        // The device's name is the owner's ("Amara's iPhone"); the model stays.
        if (key === "name" && path[path.length - 1] === "device") continue;
        out[key] = clean(item, [...path, key]);
    }
    return out;
}

/**
 * A copy of a Sentry event or breadcrumb with every string scrubbed, URLs reduced to their paths
 * and personal fields removed. The shape is otherwise unchanged.
 */
export function scrubReport<T>(report: T): T {
    return clean(report, []) as T;
}
