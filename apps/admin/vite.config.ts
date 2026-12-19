import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The console calls the Worker's /v1 routes on its own origin. Deployed, the Worker serves both
// on the admin host behind Cloudflare Access; locally Vite forwards /v1 to wrangler dev and
// /access to the fakes' Access stand-in.
export default defineConfig({
    plugins: [react()],
    server: {
        host: "127.0.0.1",
        port: 9505,
        strictPort: true,
        proxy: {
            "/v1": "http://localhost:9501",
            "/access": "http://localhost:9509",
        },
    },
    preview: { host: "127.0.0.1", port: 9505, strictPort: true },
    test: { include: ["src/**/*.test.ts", "src/**/*.test.tsx"] },
});
