import { StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";

import { COLOR, FONT } from "@rally/brand/tokens";

import { RADIUS, SPACE } from "./ui.ts";

/** A labelled text field: white, ringed in ink like the duel's answer box, with an orange caret. */
export function Field({
    label,
    help,
    problem,
    large = false,
    ...input
}: TextInputProps & {
    label: string;
    help?: string | null;
    problem?: string | null;
    large?: boolean;
}) {
    return (
        <View style={styles.wrap}>
            <Text style={styles.label}>{label.toUpperCase()}</Text>
            <TextInput
                accessibilityLabel={label}
                placeholderTextColor={COLOR.muted}
                selectionColor={COLOR.signal}
                cursorColor={COLOR.signal}
                {...input}
                style={[styles.input, large && styles.large, problem ? styles.wrong : null]}
            />
            {problem ? (
                <Text style={styles.problem} accessibilityLiveRegion="polite">
                    {problem}
                </Text>
            ) : help ? (
                <Text style={styles.help}>{help}</Text>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: { gap: SPACE.sm },
    label: { fontFamily: FONT.sans700, fontSize: 11, letterSpacing: 0.8, color: COLOR.muted },
    input: {
        minHeight: 56,
        borderRadius: RADIUS.key,
        borderWidth: 2,
        borderColor: COLOR.ink,
        backgroundColor: COLOR.white,
        paddingHorizontal: SPACE.md,
        fontFamily: FONT.sans600,
        fontSize: 17,
        color: COLOR.ink,
    },
    large: {
        minHeight: 72,
        fontFamily: FONT.display800,
        fontSize: 40,
        letterSpacing: 10,
        textAlign: "center",
    },
    wrong: { borderColor: COLOR.signalDeep },
    help: { fontFamily: FONT.sans500, fontSize: 13, lineHeight: 19, color: COLOR.muted },
    problem: { fontFamily: FONT.sans700, fontSize: 13, lineHeight: 19, color: COLOR.signalDeep },
});
