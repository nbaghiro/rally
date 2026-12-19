import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { COLOR, HATCH, PALETTES } from "@rally/brand/tokens";

import { Console } from "./console.tsx";
import { startCrashReports } from "./crash.ts";
import "./console.css";

/** The brand tokens as the custom properties console.css reads, so the palette has one source. */
export function brandVariables(): Record<string, string> {
    const you = PALETTES.orange;
    const end = HATCH.stripe + HATCH.gap;
    return {
        "--white": COLOR.white,
        "--wash": COLOR.wash,
        "--wash-2": COLOR.wash2,
        "--ink": COLOR.ink,
        "--ink-2": COLOR.ink2,
        "--muted": COLOR.muted,
        "--line": COLOR.line,
        "--you": you.you,
        "--you-deep": you.youDeep,
        "--you-tint": you.youTint,
        "--hatch": `repeating-linear-gradient(${HATCH.angle}deg, ${COLOR.hatchA} 0 ${HATCH.stripe}px, ${COLOR.hatchB} ${HATCH.stripe}px ${end}px)`,
    };
}

startCrashReports();

for (const [name, value] of Object.entries(brandVariables())) {
    document.documentElement.style.setProperty(name, value);
}

const root = document.getElementById("root");
if (root) {
    createRoot(root).render(
        <StrictMode>
            <Console />
        </StrictMode>,
    );
}
