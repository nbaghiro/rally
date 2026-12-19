import { defineConfig } from "vitest/config";

// Tests that need Postgres are `*.db.test.ts` and run with `pnpm test:db`.
export default defineConfig({ test: { include: ["*.test.ts"], exclude: ["*.db.test.ts"] } });
