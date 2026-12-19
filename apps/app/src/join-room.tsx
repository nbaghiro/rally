import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useState } from "react";

import { copy } from "./copy.ts";
import { roomCode, routeFor } from "./deep-link.ts";
import { useSession } from "./session.ts";
import { Button, Field, Notice, Page } from "./ui.tsx";

/**
 * "Have a room code?" (product.md 1.5): the way into a room after installing from a link, since
 * Rally carries nothing through the install. A code opens `/r/<code>`; rooms need an account, so a
 * guest goes through Save your rating first and lands in the room afterwards.
 */
export function JoinRoom() {
    const router = useRouter();
    const session = useSession();
    const params = useLocalSearchParams<{ code?: string }>();
    const [text, setText] = useState(params.code ?? "");
    const [problem, setProblem] = useState<string | null>(null);

    function join() {
        const code = roomCode(text);
        if (!code) {
            setProblem(copy.joinRoom.invalid);
            return;
        }
        setProblem(null);
        const who = session.status === "loading" ? "out" : session.status;
        router.push(routeFor(`/r/${code}`, who) as Href);
    }

    return (
        <Page
            title={copy.joinRoom.title}
            line={copy.joinRoom.line}
            back={() => (router.canGoBack() ? router.back() : router.replace("/"))}
            backLabel={copy.kit.back}
            testID="join-room-screen"
        >
            {problem ? <Notice text={problem} /> : null}
            <Field
                label={copy.joinRoom.label}
                value={text}
                onChangeText={(value) => setText(value.toUpperCase().slice(0, 8))}
                placeholder={copy.joinRoom.placeholder}
                autoCapitalize="characters"
                autoCorrect={false}
                autoComplete="off"
                returnKeyType="go"
                onSubmitEditing={join}
                autoFocus
                large
                testID="join-room-code"
            />
            <Button
                label={copy.joinRoom.join}
                disabled={text.replace(/[\s-]/g, "").length !== 6}
                onPress={join}
                testID="join-room-submit"
            />
        </Page>
    );
}
