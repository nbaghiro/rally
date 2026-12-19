import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** Help and contact (product.md 5.1). */
export function Help() {
    return <Screen title={copy.help.title} back padded testID="help-screen" />;
}
