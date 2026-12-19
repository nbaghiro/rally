/**
 * Usernames (product.md 1.4 and 5.3): 3 to 20 lower-case letters, digits, dots and underscores,
 * not a reserved word, and not a blocked word even when it is spaced out with dots or
 * underscores, spelled with digits for letters, or has letters repeated. Uniqueness, the 30-day
 * hold and the change limit are checked against the database.
 */

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;

const SHAPE = /^[a-z0-9._]+$/;

/** Names that could pass for staff, the product, or a system label. */
const RESERVED = new Set([
    "rally",
    "rallyapp",
    "rallyteam",
    "rallyhq",
    "rallysupport",
    "rallyofficial",
    "admin",
    "administrator",
    "support",
    "help",
    "helpdesk",
    "staff",
    "team",
    "moderator",
    "mod",
    "mods",
    "official",
    "security",
    "system",
    "root",
    "api",
    "www",
    "mail",
    "email",
    "billing",
    "legal",
    "privacy",
    "terms",
    "galleo",
    "galleoapp",
    "ghost",
    "guest",
    "bot",
    "deleted",
    "deletedplayer",
    "anonymous",
    "unknown",
    "null",
    "undefined",
    "everyone",
    "nobody",
    "me",
    "you",
    "player",
]);

/** Staff and product words, refused as any dot- or underscore-separated part of a name too. */
const STAFF = new Set([
    "rally",
    "admin",
    "administrator",
    "support",
    "staff",
    "moderator",
    "mod",
    "official",
    "security",
    "system",
    "root",
    "deleted",
    "galleo",
    "galleoapp",
]);

/** Blocked wherever they appear in the folded name. */
const ANYWHERE = [
    "fuck",
    "shit",
    "cunt",
    "nigger",
    "nigga",
    "faggot",
    "fagot",
    "retard",
    "whore",
    "slut",
    "bitch",
    "bastard",
    "rapist",
    "molest",
    "nazi",
    "hitler",
    "kkk",
    "dildo",
    "porn",
    "pussy",
    "penis",
    "vagina",
    "cock",
    "wank",
    "twat",
    "spastic",
    "tranny",
    "chink",
    "kike",
    "wetback",
    "jizz",
    "rape",
];

/**
 * Blocked only as a whole name or one dot- or underscore-separated part, because they are common
 * inside ordinary words ("class", "scunthorpe", "assess", "therapist").
 */
const WHOLE = [
    "ass",
    "arse",
    "fag",
    "sex",
    "dick",
    "hoe",
    "piss",
    "homo",
    "anal",
    "cum",
    "spic",
    "coon",
    "tits",
    "boob",
    "pedo",
    "paedo",
];

/** Substrings of a few blocked words that ordinary names contain. */
const ALLOWED = [
    "therapist",
    "grape",
    "drape",
    "scrape",
    "trapeze",
    "cocktail",
    "peacock",
    "hancock",
    "shuttlecock",
    "cockpit",
];

const DIGITS: Record<string, string> = {
    "0": "o",
    "1": "i",
    "3": "e",
    "4": "a",
    "5": "s",
    "7": "t",
    "8": "b",
    "9": "g",
};

/** The name with digits read as letters and separators dropped. */
function spell(name: string): string {
    return name
        .toLowerCase()
        .replace(/[0-9]/g, (d) => DIGITS[d] ?? "")
        .replace(/[._]/g, "");
}

/** `spell`, with repeated letters collapsed as well. */
export function foldUsername(name: string): string {
    return spell(name).replace(/(.)\1+/g, "$1");
}

function parts(name: string): string[] {
    return name
        .toLowerCase()
        .split(/[._]+/)
        .filter((part) => part !== "");
}

export type UsernameProblem = "invalid" | "reserved" | "blocked";

/** Why a name can't be used, or null when it can (before the uniqueness and hold checks). */
export function usernameProblem(name: string): UsernameProblem | null {
    if (name.length < USERNAME_MIN || name.length > USERNAME_MAX || !SHAPE.test(name)) {
        return "invalid";
    }
    if (/^[._]|[._]$|[._]{2}/.test(name)) return "invalid";
    if (/^\d+$/.test(name)) return "invalid";
    const folded = foldUsername(name);
    const plain = name.replace(/[._]/g, "");
    const pieces = parts(name);
    const kept = ALLOWED.reduce((text, word) => text.replaceAll(word, ""), folded);
    if (ANYWHERE.some((word) => kept.includes(word))) return "blocked";
    const spelled = spell(name);
    const spelledParts = pieces.map(spell);
    if (WHOLE.some((word) => spelled === word || spelledParts.includes(word))) return "blocked";
    if (RESERVED.has(plain) || RESERVED.has(folded) || pieces.some((p) => STAFF.has(p))) {
        return "reserved";
    }
    if (/^(rally|admin|support|staff|official|moderator)/.test(folded)) return "reserved";
    return null;
}

/** A starting point for suggestions: an email's local part or a name, cut to a valid stem. */
export function usernameStem(source: string): string {
    const cleaned = source
        .toLowerCase()
        .split("@")[0]
        ?.normalize("NFKD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/[^a-z0-9._]+/g, "_")
        .replace(/[._]{2,}/g, "_")
        .replace(/^[._]+|[._]+$/g, "")
        .replace(/^\d+/, "")
        .slice(0, 14)
        .replace(/[._]+$/, "");
    if (!cleaned || cleaned.length < USERNAME_MIN || usernameProblem(cleaned) !== null) {
        return "racer";
    }
    return cleaned;
}

/**
 * Names to offer, best first: the stem itself, then the stem with an underscore and a letter, a
 * short number, or both, as in "amara_o2". `random` returns a number in [0, 1).
 */
export function usernameCandidates(stem: string, random: () => number, count = 12): string[] {
    const base = stem.slice(0, 14);
    const out = new Set<string>();
    if (usernameProblem(base) === null) out.add(base);
    const letters = "abcdefghjkmnoprstuvwxyz";
    let guard = 0;
    while (out.size < count && guard++ < count * 10) {
        const letter = letters[Math.floor(random() * letters.length)] ?? "x";
        const digits = String(Math.floor(random() * 90) + 10);
        const shape = Math.floor(random() * 3);
        const name =
            shape === 0
                ? `${base}_${letter}${digits.slice(0, 1)}`
                : shape === 1
                  ? `${base}${digits}`
                  : `${base}.${digits}`;
        if (usernameProblem(name) === null) out.add(name);
    }
    return [...out];
}
