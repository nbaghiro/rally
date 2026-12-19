import { useEffect, useState } from "react";

/** The console's pages, kept in the URL hash so a link to a player or match can be shared. */
export type Route =
    | { page: "players"; q: string }
    | { page: "player"; id: string }
    | { page: "match"; id: string }
    | { page: "holds" }
    | { page: "reports"; status: "open" | "mine" | "closed" }
    | { page: "schedule" }
    | { page: "health" }
    | { page: "config" };

export type Page = Route["page"];

export function parseRoute(hash: string): Route {
    const [path = "", search = ""] = hash.replace(/^#/, "").split("?");
    const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
    const query = new URLSearchParams(search);
    const [head, id] = parts;
    if (head === "players" && id) return { page: "player", id };
    if (head === "matches" && id) return { page: "match", id };
    if (head === "holds") return { page: "holds" };
    if (head === "reports") {
        const status = query.get("status");
        return {
            page: "reports",
            status: status === "mine" || status === "closed" ? status : "open",
        };
    }
    if (head === "schedule") return { page: "schedule" };
    if (head === "health") return { page: "health" };
    if (head === "config") return { page: "config" };
    return { page: "players", q: query.get("q") ?? "" };
}

export function hrefFor(route: Route): string {
    switch (route.page) {
        case "players":
            return route.q ? `#/players?q=${encodeURIComponent(route.q)}` : "#/players";
        case "player":
            return `#/players/${encodeURIComponent(route.id)}`;
        case "match":
            return `#/matches/${encodeURIComponent(route.id)}`;
        case "reports":
            return route.status === "open" ? "#/reports" : `#/reports?status=${route.status}`;
        default:
            return `#/${route.page}`;
    }
}

export function go(route: Route): void {
    window.location.hash = hrefFor(route);
}

export function useRoute(): Route {
    const [route, setRoute] = useState(() => parseRoute(window.location.hash));
    useEffect(() => {
        const update = () => setRoute(parseRoute(window.location.hash));
        window.addEventListener("hashchange", update);
        return () => window.removeEventListener("hashchange", update);
    }, []);
    return route;
}
