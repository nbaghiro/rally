import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Two projects: plain TypeScript beside the Worker on Node, and `*.workerd.test.ts` inside
// workerd with the Worker's own wrangler.jsonc (its objects, bindings and compatibility date).
export default defineConfig({
    test: {
        projects: [
            {
                test: {
                    name: "node",
                    include: ["src/**/*.test.ts"],
                    exclude: ["src/**/*.workerd.test.ts"],
                },
            },
            {
                plugins: [cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } })],
                test: { name: "workerd", include: ["src/**/*.workerd.test.ts"] },
            },
        ],
    },
});
