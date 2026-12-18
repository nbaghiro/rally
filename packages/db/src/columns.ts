import { customType } from "drizzle-orm/pg-core";

/** Case-insensitive text, for usernames and staff emails. The extension is in the first migration. */
export const citext = customType<{ data: string }>({
    dataType() {
        return "citext";
    },
});
