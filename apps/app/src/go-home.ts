import type { useRouter } from "expo-router";

/**
 * Back to the first screen after signing in, up or out, with the screens in between closed, so
 * the stack never holds two copies of the start screen.
 */
export function goHome(router: ReturnType<typeof useRouter>): void {
    if (router.canDismiss()) router.dismissAll();
    router.replace("/");
}
