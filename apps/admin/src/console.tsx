import { useEffect, useState } from "react";

import { COLOR, FONT } from "@rally/brand/tokens";

import { readStatus, type Status } from "./status.ts";

const STATUS_TEXT = {
    loading: "Checking the API…",
    upStandIns: "The API is up, running with local stand-ins.",
    up: "The API is up.",
} as const;

/** The console's shell: the header and the API's status. Each tool gets its own file. */
export function Console() {
    const [status, setStatus] = useState<Status>({ state: "loading" });

    useEffect(() => {
        let live = true;
        readStatus().then((next) => {
            if (live) setStatus(next);
        });
        return () => {
            live = false;
        };
    }, []);

    const text =
        status.state === "loading"
            ? STATUS_TEXT.loading
            : status.state === "up"
              ? status.standIns
                  ? STATUS_TEXT.upStandIns
                  : STATUS_TEXT.up
              : status.message;

    return (
        <main style={{ fontFamily: "system-ui, sans-serif", color: COLOR.ink, padding: 32 }}>
            <header style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <svg viewBox="0 0 34 24" width="34" height="24" aria-hidden="true">
                    <path d="M9 0h11L13 24H2z" fill={COLOR.ink} />
                    <path d="M22 0h12l-7 24H15z" fill={COLOR.signal} />
                </svg>
                <h1 style={{ fontFamily: FONT.display900, fontStyle: "italic", fontSize: 24 }}>
                    Rally admin
                </h1>
            </header>
            <p role="status" style={{ marginTop: 16, color: COLOR.ink2 }}>
                {text}
            </p>
        </main>
    );
}
