import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** Leaderboards (product.md 3.3): friends, country and global, per mode. */
export function Leaderboards() {
    return <Screen title={copy.leaderboards.title} back padded testID="leaderboards-screen" />;
}
