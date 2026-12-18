import { defineConfig } from "vitest/config";

// Unit tests only; tests that need Postgres are `*.db.test.ts` and run with `pnpm test:db`.
export default defineConfig({
    test: { include: ["src/**/*.test.ts"], exclude: ["src/**/*.db.test.ts"] },
});
