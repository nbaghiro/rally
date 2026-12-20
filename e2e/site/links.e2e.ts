import { expect, test, type APIRequestContext } from "@playwright/test";

// Every link and anchor on the site resolves (product.md 1.1): each page's internal links answer
// 200, each #fragment names an element on its page, outside links are https and mail goes to our
// own addresses, and the files the stores and crawlers read are served as they expect.

const PAGES = [
    "/",
    "/support/",
    "/fair-play/",
    "/community/",
    "/privacy/",
    "/terms/",
    "/delete-account/",
    "/credits/",
    "/r/KQ7M2P",
    "/no-such-page/",
];

type Found = { from: string; href: string };

/** The id attributes on a page and the links it makes, read from its HTML. */
async function read(request: APIRequestContext, path: string) {
    const reply = await request.get(path);
    const html = await reply.text();
    const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1] ?? ""));
    const hrefs = [...html.matchAll(/<a\b[^>]*\shref="([^"]*)"/g)].map((m) => m[1] ?? "");
    return { status: reply.status(), ids, hrefs };
}

test("every internal link answers and every anchor exists @s1.1", async ({ request, baseURL }) => {
    const origin = new URL(baseURL ?? "").origin;
    const pages = new Map<string, Awaited<ReturnType<typeof read>>>();
    for (const path of PAGES) pages.set(path, await read(request, path));

    const links: Found[] = [];
    for (const [from, page] of pages) {
        for (const href of page.hrefs) links.push({ from, href });
    }
    expect(links.length).toBeGreaterThan(50);

    const broken: string[] = [];
    const checked = new Map<string, Awaited<ReturnType<typeof read>>>();
    for (const { from, href } of links) {
        if (href.startsWith("mailto:")) {
            if (!/^mailto:[a-z.]+@[a-z0-9.-]+(\?subject=[^"]+)?$/.test(href)) {
                broken.push(`${from}: ${href} isn't a mail address`);
            }
            continue;
        }
        const url = new URL(href, `${origin}${from}`);
        if (url.origin !== origin) {
            if (url.protocol !== "https:") broken.push(`${from}: ${href} isn't https`);
            continue;
        }
        const path = url.pathname;
        let target = pages.get(path) ?? checked.get(path);
        if (!target) {
            target = await read(request, path);
            checked.set(path, target);
        }
        const same = path === new URL(from, origin).pathname;
        if (!same && target.status !== 200)
            broken.push(`${from}: ${href} answered ${target.status}`);
        const id = decodeURIComponent(url.hash.slice(1));
        if (id && !target.ids.has(id)) broken.push(`${from}: ${href} has no #${id} to land on`);
    }
    expect(broken).toEqual([]);
});

test("the Universal Links and App Links files are served as JSON @s1.1", async ({ request }) => {
    const apple = await request.get("/.well-known/apple-app-site-association");
    expect(apple.status()).toBe(200);
    expect(apple.headers()["content-type"]).toContain("application/json");
    const association = (await apple.json()) as {
        applinks: { details: { appIDs: string[]; components: { "/": string }[] }[] };
    };
    expect(Array.isArray(association.applinks.details)).toBe(true);
    for (const detail of association.applinks.details) {
        expect(detail.components.map((c) => c["/"])).toEqual(
            expect.arrayContaining(["/r/*", "/u/*", "/d/*"]),
        );
    }

    const android = await request.get("/.well-known/assetlinks.json");
    expect(android.status()).toBe(200);
    expect(android.headers()["content-type"]).toContain("application/json");
    const links = (await android.json()) as {
        relation: string[];
        target: { package_name: string };
    }[];
    expect(Array.isArray(links)).toBe(true);
    for (const link of links) {
        expect(link.relation).toContain("delegate_permission/common.handle_all_urls");
    }
});

test("the sitemap lists every page and robots keeps the apps out @s1.1", async ({ request }) => {
    const sitemap = await request.get("/sitemap.xml");
    expect(sitemap.status()).toBe(200);
    const listed = [...(await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map(
        (m) => new URL(m[1] ?? "").pathname,
    );
    expect(listed.sort()).toEqual(
        PAGES.filter((p) => p.endsWith("/") && p !== "/no-such-page/").sort(),
    );
    for (const path of listed) expect((await request.get(path)).status(), path).toBe(200);

    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toContain("Disallow: /play/");
    expect(robots).toContain("Disallow: /admin/");
    expect(robots).toMatch(/^Sitemap: \S+\/sitemap\.xml$/m);
});
