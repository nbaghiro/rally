import type { APIRoute } from "astro";

import { ANDROID_CERTIFICATES, assetLinks } from "../../associations.ts";

export const GET: APIRoute = () =>
    new Response(JSON.stringify(assetLinks(ANDROID_CERTIFICATES)), {
        headers: { "Content-Type": "application/json" },
    });
