import { defineConfig } from "vitest/config";

// Only the plain TypeScript beside the screens; React Native code is checked on the devices.
export default defineConfig({
    test: { include: ["src/**/*.test.ts"], exclude: ["src/**/*.jest.test.ts"] },
    define: { __DEV__: "true" },
});
