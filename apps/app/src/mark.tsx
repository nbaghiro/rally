import Svg, { Path } from "react-native-svg";

import { MARK } from "@rally/brand/mark";
import { COLOR } from "@rally/brand/tokens";

/** The two plates: the other player behind in ink, you in front in your colour. */
export function Mark({
    size = 34,
    you = COLOR.signal,
    label,
}: {
    size?: number;
    you?: string;
    label?: string;
}) {
    return (
        <Svg
            width={size}
            height={(size * MARK.height) / MARK.width}
            viewBox={`0 0 ${MARK.width} ${MARK.height}`}
            {...(label ? { accessible: true, accessibilityLabel: label } : { accessible: false })}
        >
            <Path d={MARK.them} fill={COLOR.ink} />
            <Path d={MARK.you} fill={you} />
        </Svg>
    );
}
