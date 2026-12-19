import { Redirect } from "expo-router";

import { Account } from "./account.tsx";
import { useSession } from "./session.ts";
import { Welcome } from "./welcome.tsx";

/** The first screen: welcome when signed out, the profile step for a new account, else home. */
export function Start() {
    const session = useSession();
    if (session.status === "loading") return null;
    if (session.status === "profile") return <Redirect href="/sign-up" />;
    if (session.status === "in") return <Account me={session.me} />;
    return <Welcome />;
}
