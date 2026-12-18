import { defineConfig } from "astro/config";

import { siteUrl } from "@rally/brand/product";

export default defineConfig({
    site: siteUrl(process.env.PUBLIC_SITE_URL),
    output: "static",
    trailingSlash: "always",
    server: { host: "127.0.0.1", port: 9500 },
    vite: { server: { strictPort: true } },
    devToolbar: { enabled: false },
});
