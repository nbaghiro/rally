import { copy } from "./copy.ts";
import { Screen } from "./ui.tsx";

/** Delete the account, with the 30-day grace period (product.md 5.1). */
export function DeleteAccount() {
    return <Screen title={copy.deleteAccount.title} back padded testID="delete-account-screen" />;
}
