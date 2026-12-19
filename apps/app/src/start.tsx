import { Redirect, useLocalSearchParams, type Href } from "expo-router";
import { useEffect, useMemo } from "react";
import { Platform } from "react-native";

import { Account } from "./account.tsx";
import { needsFor, rememberNext, routeFor, takeNext } from "./deep-link.ts";
import { playAsGuest, useSession } from "./session.ts";
import { Welcome } from "./welcome.tsx";

/**
 * The first screen. In the apps a guest or an account goes to the lobby, a new account to its
 * profile step, and a first launch to the welcome screen with Play a duel (product.md 1.3). A link
 * that arrived before the session was known (`?next=`) or one kept through sign-in opens from
 * here. The web player in v1 has no lobby: a signed-in visitor sees their account there.
 */
export function Start() {
    const session = useSession();
    const params = useLocalSearchParams<{ next?: string }>();
    const linked = params.next?.startsWith("/") ? params.next : null;
    const ready = session.status !== "out" && session.status !== "loading";
    // Taken once when someone is in, so a path kept through sign-in opens once.
    const next = useMemo(() => linked ?? (ready ? takeNext() : null), [linked, ready]);
    const wantsGuest = next !== null && needsFor(next) === "player" && session.status === "out";

    useEffect(() => {
        if (wantsGuest) playAsGuest().catch(() => undefined);
    }, [wantsGuest]);

    if (session.status === "loading") return null;
    if (session.status === "profile") {
        rememberNext(next);
        return <Redirect href="/sign-up" />;
    }
    if (Platform.OS === "web") {
        return session.status === "in" ? <Account me={session.me} /> : <Welcome />;
    }
    if (next && !wantsGuest) return <Redirect href={routeFor(next, session.status) as Href} />;
    if (session.status === "in" || session.status === "guest") return <Redirect href="/lobby" />;
    return <Welcome />;
}
