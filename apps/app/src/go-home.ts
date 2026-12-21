import { useNavigation, useRouter } from "expo-router";
import { useCallback } from "react";

/**
 * Back to the first screen after signing in, up or out, with every screen in between closed, so
 * the stack never holds two copies of the start screen. Each caller is a screen of the app's
 * stack. The pop goes to that stack and only when it holds more than one screen: the router's
 * dismissAll asked first and acted later, and could reach a stack already down to one.
 */
export function useGoHome(): () => void {
    const navigation = useNavigation();
    const router = useRouter();
    return useCallback(() => {
        // On Android a Google or Apple sign-in finishes twice, in the sign-in screen and in the
        // /auth link above it, and only the screen in front goes home.
        if (!navigation.isFocused()) return;
        if (navigation.getState()?.index) navigation.dispatch({ type: "POP_TO_TOP" });
        router.replace("/");
    }, [navigation, router]);
}
