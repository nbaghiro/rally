import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

const APPS = ["app", "worker", "site", "admin", "fakes", "spike"];

/** Forbids importing the other apps, by package name or by relative path. */
function otherApps(self) {
    const names = APPS.filter((name) => name !== self).join("|");
    const message = "Apps never import other apps. Shared code belongs in packages/.";
    return {
        "no-restricted-imports": [
            "error",
            {
                patterns: [
                    { regex: `^(${names})(/|$)`, message },
                    { regex: `^(\\.\\./)+(apps/)?(${names})(/|$)`, message },
                ],
            },
        ],
    };
}

/** A package may import only the listed workspace packages and npm modules. */
function onlyImports(regex, message) {
    return {
        "no-restricted-imports": [
            "error",
            {
                patterns: [
                    { regex: "^(\\.\\./)+(apps|packages)(/|$)", message },
                    { regex, message },
                ],
            },
        ],
    };
}

export default tseslint.config(
    {
        ignores: [
            "**/node_modules/**",
            "**/dist/**",
            "**/.expo/**",
            "**/.astro/**",
            "**/.wrangler/**",
            "**/ios/**",
            "**/android/**",
            "**/expo-env.d.ts",
            "**/worker-configuration.d.ts",
            "apps/worker/public/**",
            ".scratchpad/**",
            ".claude/**",
            ".tmp/**",
            ".docs/**",
        ],
    },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
        files: ["**/*.{ts,tsx}"],
        plugins: { "react-hooks": reactHooks },
        rules: {
            ...reactHooks.configs.recommended.rules,
            "@typescript-eslint/no-explicit-any": "error",
            "@typescript-eslint/consistent-type-imports": "error",
            "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
            "no-console": "error",
            "no-void": "error",
        },
    },
    {
        files: ["**/*.{js,cjs,mjs}"],
        languageOptions: { globals: { ...globals.node } },
    },
    {
        // Maestro's runScript files: its own globals, and each flow's env values as variables.
        files: ["apps/app/maestro/**/*.js"],
        languageOptions: {
            sourceType: "script",
            globals: {
                http: "readonly",
                json: "readonly",
                output: "writable",
                maestro: "readonly",
            },
        },
        rules: { "no-undef": "off" },
    },
    {
        // The site's browser scripts in public/ are classic scripts served as they are.
        files: ["apps/site/public/**/*.js"],
        languageOptions: { sourceType: "script", globals: { ...globals.browser } },
    },
    ...APPS.map((app) => ({ files: [`apps/${app}/**`], rules: otherApps(app) })),
    {
        // React Native bundles images and fonts through require().
        files: ["apps/app/**"],
        rules: {
            "@typescript-eslint/no-require-imports": [
                "error",
                { allow: ["\\.(png|jpe?g|webp|otf|ttf|woff2|json|wav)$"] },
            ],
        },
    },
    {
        // Metro's config is CommonJS.
        files: ["apps/app/metro.config.js"],
        rules: { "@typescript-eslint/no-require-imports": "off" },
    },
    {
        files: ["packages/rules/**"],
        ignores: ["packages/rules/*.config.ts"],
        rules: onlyImports(
            "^(?![.])",
            "rules is plain TypeScript and imports nothing from the repo, Cloudflare or npm.",
        ),
    },
    {
        files: ["packages/contract/**"],
        ignores: ["packages/contract/*.config.ts", "packages/contract/**/*.test.ts"],
        rules: onlyImports("^(?![.]|zod$|zod/)", "contract imports only zod."),
    },
    {
        files: ["packages/db/**"],
        rules: onlyImports(
            "^(@rally/(rules|brand)|cloudflare:|react|expo|hono)",
            "db imports only contract from the repo.",
        ),
    },
    {
        // Tests may read fixtures from disk.
        files: ["packages/rules/**/*.test.ts"],
        rules: onlyImports(
            "^(?![.]|vitest$|node:)",
            "rules tests import only vitest and Node's built-ins besides the rules.",
        ),
    },
);
