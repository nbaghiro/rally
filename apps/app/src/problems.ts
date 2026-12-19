import { ApiError } from "./api.ts";
import { copy } from "./copy.ts";

/** The sentence a sign-in screen shows for an error: what happened and what to do next. */
export function problemFor(error: unknown): string {
    if (!(error instanceof ApiError)) return copy.errors.generic;
    switch (error.code) {
        case "offline":
            return copy.errors.offline;
        case "code_invalid":
            return copy.errors.code_invalid;
        case "code_expired":
            return copy.errors.code_expired;
        case "too_many_attempts":
            return copy.errors.too_many_attempts;
        case "identity_in_use":
            return copy.errors.identity_in_use;
        case "rate_limited":
            return copy.errors.rate_limited;
        case "handoff_expired":
        case "session_expired":
            return copy.auth.failed;
        default:
            return copy.errors.generic;
    }
}

/** Whether the screen should send a fresh code along with the message. */
export function needsNewCode(error: unknown): boolean {
    return (
        error instanceof ApiError &&
        (error.code === "code_expired" || error.code === "too_many_attempts")
    );
}
