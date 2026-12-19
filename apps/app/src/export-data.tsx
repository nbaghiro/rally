import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** Export my data (product.md 5.1). */
export function ExportData() {
    return <Screen title={copy.exportData.title} back padded testID="export-data-screen" />;
}
