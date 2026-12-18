// Whether `@neon/auth/server` loads and runs in workerd under nodejs_compat. It is imported lazily
// so the rest of the spike Worker still runs if the import fails. The SDK is pointed at the given
// base (the stand-in locally) and asked to sign in by email code and read the session.
export type SdkCheck = {
    imported: boolean;
    importError: string | null;
    signedIn: boolean;
    sessionRead: boolean;
    cookieSet: boolean;
    /** The SDK returns the body and cookies only, so `set-auth-jwt` never reaches the caller. */
    jwtExposed: boolean;
    error: string | null;
};

const loadSdk = () => import("@neon/auth/server");

export async function sdkCheck(baseUrl: string, email: string, code: string): Promise<SdkCheck> {
    const result: SdkCheck = {
        imported: false,
        importError: null,
        signedIn: false,
        sessionRead: false,
        cookieSet: false,
        jwtExposed: false,
        error: null,
    };
    let sdk: Awaited<ReturnType<typeof loadSdk>>;
    try {
        sdk = await loadSdk();
        result.imported = true;
    } catch (error) {
        result.importError = error instanceof Error ? error.message : String(error);
        return result;
    }
    try {
        const jar = new Map<string, string>();
        const server = sdk.createAuthServer({
            baseUrl,
            cookieSecret: "rally-local-spike-cookie-secret-0123456789",
            log: {
                error: () => undefined,
                warn: () => undefined,
                info: () => undefined,
                debug: () => undefined,
            },
            context: () => ({
                getCookies: () =>
                    [...jar]
                        .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
                        .join("; "),
                setCookie: (name: string, value: string) => {
                    jar.set(name, value);
                },
                getHeader: () => null,
                getOrigin: () => new URL(baseUrl).origin,
                getFramework: () => "hono",
            }),
        });
        // The SDK serves this endpoint, but its types leave the email code plugin out.
        const signIn = await (
            server.signIn as unknown as {
                emailOtp(body: { email: string; otp: string }): Promise<{ error: unknown }>;
            }
        ).emailOtp({ email, otp: code });
        result.signedIn = signIn.error === null;
        result.cookieSet = jar.has(sdk.NEON_AUTH_SESSION_COOKIE_NAME);
        const session = await server.getSession({ query: { disableCookieCache: "true" } });
        result.sessionRead = session.error === null && session.data !== null;
        result.jwtExposed = JSON.stringify(session).includes("set-auth-jwt");
    } catch (error) {
        result.error = error instanceof Error ? error.message : String(error);
    }
    return result;
}
