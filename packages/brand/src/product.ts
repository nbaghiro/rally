/**
 * Rally's name and addresses. The domain and the store ids wait on the trademark and store-name
 * check (open decision 9), so each comes from the environment with these as defaults.
 */
export const PRODUCT = {
    name: "Rally",
    publisher: "GalleoApp, Inc.",
    scheme: "rally",
    /** Bundle id and Android package. */
    appId: "app.rally.duels",
    siteUrl: "https://rally.app",
} as const;

/** The site's origin from an environment value, falling back to the default domain. */
export function siteUrl(value: string | undefined): string {
    const url = new URL(value?.trim() || PRODUCT.siteUrl);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
        throw new Error("The site address must be an http or https URL.");
    }
    return url.origin;
}

/** The bundle id and Android package from an environment value, or the default. */
export function appId(value: string | undefined): string {
    const id = value?.trim() || PRODUCT.appId;
    if (!/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/.test(id)) {
        throw new Error(`"${id}" isn't a valid bundle id and Android package.`);
    }
    return id;
}
