import { defineConfig } from "drizzle-kit";

import { databaseUrl } from "./src/connection.ts";

export default defineConfig({
    dialect: "postgresql",
    schema: "./src/schema.ts",
    out: "./migrations",
    dbCredentials: { url: databaseUrl(process.env.DATABASE_URL) },
});
