/** Addresses the site links to from more than one page, each from one setting. */
import { appId, PRODUCT, siteUrl } from "@rally/brand/product";

/** Empty values count as unset, so a blank variable in the host's settings can't break links. */
export function setting(value: string | undefined): string | null {
    const trimmed = value?.trim();
    return trimmed ? trimmed : null;
}

/** The site's own address, for canonical links, the sitemap, robots.txt and the QR code. */
export const SITE_URL = siteUrl(process.env.PUBLIC_SITE_URL);

/** The web player, served by the Worker beside the site. */
export const PLAY_PATH = "/play/";
export const SIGN_IN_PATH = "/play/sign-in";

export const APP_ID = appId(process.env.RALLY_APP_ID);

export type Store = "appStore" | "play";

export type Stores = Record<Store, string | null>;

/**
 * The store listings, from one setting: the App Store's numeric id, which exists once the listing
 * does. Google Play's address follows from the package name. A badge shows only when its store
 * has an address.
 */
export function stores(appStoreId: string | null, packageName: string = APP_ID): Stores {
    return {
        appStore:
            appStoreId && /^\d+$/.test(appStoreId)
                ? `https://apps.apple.com/app/id${appStoreId}`
                : null,
        play: `https://play.google.com/store/apps/details?id=${packageName}`,
    };
}

export const STORES = stores(setting(process.env.PUBLIC_APP_STORE_ID));

const host = new URL(SITE_URL).hostname.replace(/^www\./, "");

export const SUPPORT_EMAIL = `support@${host}`;
export const PRIVACY_EMAIL = `privacy@${host}`;
export const FAIR_PLAY_EMAIL = `fairplay@${host}`;

export function mailto(address: string = SUPPORT_EMAIL, subject?: string): string {
    return subject
        ? `mailto:${address}?subject=${encodeURIComponent(subject)}`
        : `mailto:${address}`;
}

export const PUBLISHER = PRODUCT.publisher;

/** The site's pages, as the sitemap lists them. */
export const PAGES = [
    "/",
    "/support/",
    "/fair-play/",
    "/community/",
    "/privacy/",
    "/terms/",
    "/delete-account/",
    "/credits/",
] as const;
