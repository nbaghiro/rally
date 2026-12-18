import { defineConfig } from "vitest/config";

// Plain TypeScript beside the Worker. Tests that need workerd (the objects) run under wrangler.
export default defineConfig({ test: { include: ["src/**/*.test.ts"] } });
