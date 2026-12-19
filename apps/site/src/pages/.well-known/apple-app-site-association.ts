import type { APIRoute } from "astro";

import { APPLE_TEAM_ID, appleAppSiteAssociation } from "../../associations.ts";

export const GET: APIRoute = () =>
    new Response(JSON.stringify(appleAppSiteAssociation(APPLE_TEAM_ID)), {
        headers: { "Content-Type": "application/json" },
    });
