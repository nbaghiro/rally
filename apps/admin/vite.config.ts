import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The console calls the Worker's /v1 routes on its own origin. Deployed, the Worker serves both
// on the admin host behind Cloudflare Access; locally Vite forwards /v1 to wrangler dev and
// /access to the fakes' Access stand-in. The e2e suite points both at the test stack.
const api = process.env.RALLY_API_URL?.trim() || "http://localhost:9501";
const fakes = process.env.FAKES_URL?.trim() || "http://localhost:9509";

export default defineConfig({
    plugins: [react()],
    server: {
        host: "127.0.0.1",
        port: 9505,
        strictPort: true,
        proxy: {
            "/v1": api,
            "/access": fakes,
        },
    },
    preview: { host: "127.0.0.1", port: 9505, strictPort: true },
    test: { include: ["src/**/*.test.ts", "src/**/*.test.tsx"] },
});
