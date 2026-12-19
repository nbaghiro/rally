import * as WebBrowser from "expo-web-browser";
import { Platform } from "react-native";

import { PRODUCT } from "@rally/brand/product";

import { apiUrl } from "./api.ts";
import { redeemHandoff } from "./session.ts";

/**
 * Google and Apple by redirect (plan.md "Sign-in with Neon Auth"). The Worker sends the browser to
 * the provider through Neon and back to `rally://auth?handoff=…`, or to `/play/auth` for the web
 * player, and the app swaps that one-time code for a session.
 */

export type Provider = "google" | "apple";

/** Apple is offered on iPhone and the web, as product.md 1.4 says; Google everywhere. */
export function offered(provider: Provider): boolean {
    return provider === "google" || Platform.OS !== "android";
}

/** `redirected` means the web page is on its way to the provider and comes back to /play/auth. */
export type SocialResult = "signed_in" | "cancelled" | "failed" | "redirected";

export async function signInWith(provider: Provider): Promise<SocialResult> {
    const to = Platform.OS === "web" ? "web" : "app";
    const start = `${apiUrl()}/v1/auth/${provider}/start?to=${to}`;
    if (Platform.OS === "web") {
        window.location.assign(start);
        return "redirected";
    }
    const result = await WebBrowser.openAuthSessionAsync(start, `${PRODUCT.scheme}://auth`);
    if (result.type !== "success") return "cancelled";
    return finishRedirect(new URL(result.url).searchParams);
}

/** Reads the parameters a redirect sign-in came back with and redeems the handoff. */
export async function finishRedirect(params: URLSearchParams): Promise<SocialResult> {
    const error = params.get("error");
    if (error) return error === "cancelled" ? "cancelled" : "failed";
    const handoff = params.get("handoff");
    if (!handoff) return "failed";
    await redeemHandoff(handoff);
    return "signed_in";
}
