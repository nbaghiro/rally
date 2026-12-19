import type { APIRoute } from "astro";

import { PAGES, SITE_URL } from "../links.ts";

export const GET: APIRoute = () => {
    const urls = PAGES.map((path) => `<url><loc>${new URL(path, SITE_URL)}</loc></url>`).join("");
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>\n`;
    return new Response(xml, { headers: { "Content-Type": "application/xml" } });
};
