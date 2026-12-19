import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** Past dailies (product.md 2.11); playing them is Pro, and archive attempts are unscored. */
export function DailyArchive() {
    return <Screen title={copy.dailyArchive.title} back padded testID="daily-archive-screen" />;
}
