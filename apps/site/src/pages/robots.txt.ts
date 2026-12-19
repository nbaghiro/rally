import type { APIRoute } from "astro";

import { SITE_URL } from "../links.ts";

// The web player and the admin console are apps, not pages to index.
export const GET: APIRoute = () =>
    new Response(
        `User-agent: *\nAllow: /\nDisallow: /play/\nDisallow: /admin/\n\nSitemap: ${new URL("/sitemap.xml", SITE_URL)}\n`,
        { headers: { "Content-Type": "text/plain" } },
    );
