import { readLink, routeFor, SITE } from "./deep-link.ts";
import { currentSession } from "./session.ts";

/**
 * Expo Router hands every incoming link to this before it navigates (`app/+native-intent.tsx`).
 * Anything that isn't a Rally link, such as the development client's own, passes through as it
 * came.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
    try {
        const target = readLink(path, SITE);
        if (!target) return path;
        return routeFor(target, currentSession().status);
    } catch {
        return path;
    }
}
