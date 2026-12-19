import { RoomCode, Username } from "@rally/contract/primitives";

/** What the link page says for a room, profile or daily link. */
export interface LinkText {
    kind: string;
    name: string;
    help: string;
}

/**
 * The text for `/r/CODE`, `/u/name` and `/d/214` (product.md 1.5), or null when the address
 * isn't a link Rally makes. With the app installed, Universal Links and App Links open the app
 * instead and this page is never seen.
 */
export function linkText(prefix: string, value: string): LinkText | null {
    if (prefix === "r") {
        const code = value.toUpperCase();
        if (!RoomCode.safeParse(code).success) return null;
        return {
            kind: "Room code",
            name: code,
            help:
                "Open Rally on your phone, go to Friends, then Rooms, and enter this code. If " +
                "Rally isn't installed yet, get it below. Its first screen asks whether you have " +
                "a room code. Rooms need a Rally account, which you can make in the app.",
        };
    }
    if (prefix === "u") {
        const name = value.toLowerCase();
        if (!Username.safeParse(name).success) return null;
        return {
            kind: "Player",
            name,
            help:
                "Open this link on a phone with Rally installed to see their profile, add them " +
                "as a friend or challenge them to a duel.",
        };
    }
    if (prefix === "d") {
        if (!/^[1-9]\d{0,5}$/.test(value)) return null;
        return {
            kind: "Daily puzzle",
            name: `Daily No. ${value}`,
            help:
                "Everyone gets the same daily puzzle each day. Open this link on a phone with " +
                "Rally installed to play it.",
        };
    }
    return null;
}
