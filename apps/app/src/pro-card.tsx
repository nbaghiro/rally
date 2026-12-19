import { useRouter } from "expo-router";
import { StyleSheet, Text } from "react-native";

import { copy } from "./copy.ts";
import { Button, COLOR, Panel, SPACE, TYPE } from "./ui.tsx";

/**
 * The inline Pro card that stands where a Pro feature would be (product.md 5.5): what the feature
 * does, and the free week. Never a full-screen interstitial and never in onboarding.
 */
export function ProCard({ line, testID = "pro-card" }: { line: string; testID?: string }) {
    const router = useRouter();
    return (
        <Panel tone="ink" testID={testID}>
            <Text style={[TYPE.subheading, styles.title]}>{copy.proCard.title}</Text>
            <Text style={[TYPE.body, styles.line]}>{line}</Text>
            <Button
                label={copy.proCard.action}
                size="md"
                onPress={() => router.push("/settings/subscription")}
                testID={`${testID}-try`}
            />
        </Panel>
    );
}

const styles = StyleSheet.create({
    title: { color: COLOR.white },
    line: { color: COLOR.white, opacity: 0.8, marginTop: SPACE.xs, marginBottom: SPACE.md },
});
