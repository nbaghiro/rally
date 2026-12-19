import { Redirect } from "expo-router";
import { Platform } from "react-native";

import { Account } from "./account.tsx";
import { useSession } from "./session.ts";
import { Welcome } from "./welcome.tsx";

/**
 * The first screen. In the apps a guest or an account goes to the lobby, and a new account to its
 * profile step. The web player in v1 has no lobby: a signed-in visitor sees their account there.
 */
export function Start() {
    const session = useSession();
    if (session.status === "loading") return null;
    if (session.status === "profile") return <Redirect href="/sign-up" />;
    if (Platform.OS === "web") {
        return session.status === "in" ? <Account me={session.me} /> : <Welcome />;
    }
    if (session.status === "in" || session.status === "guest") return <Redirect href="/lobby" />;
    return <Welcome />;
}
