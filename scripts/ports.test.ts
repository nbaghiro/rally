import { describe, expect, it } from "vitest";

import { outOfRange, PORTS, portsIn, problems } from "./ports.ts";

describe("ports", () => {
    it("keeps every service in the dev block", () => {
        for (const port of Object.values(PORTS)) expect(outOfRange(port)).toBe(false);
        expect(outOfRange(19505)).toBe(false);
        expect(outOfRange(8061)).toBe(true);
    });

    it("finds addresses, flags, settings and adb reverse ports", () => {
        const text = [
            "url: http://localhost:8080/x",
            "expo start --port 9503",
            '"inspector_port": 9229,',
            'adb reverse "tcp:5555"',
            "server: { port: 3000 }",
        ].join("\n");
        expect(portsIn(text).map((found) => found.port)).toEqual([8080, 9503, 9229, 5555, 3000]);
    });

    it("finds nothing out of place in the repo", () => {
        expect(problems()).toEqual([]);
    });
});
