import QRCode from "qrcode";
import { describe, expect, it } from "vitest";

import { qr } from "./qr.ts";

describe("qr", () => {
    it("draws one square for every dark module", () => {
        const text = "https://rally.app/#download";
        const { size, path } = qr(text);
        const dark = QRCode.create(text, { errorCorrectionLevel: "M" }).modules.data.filter(
            Boolean,
        );
        expect(size).toBeGreaterThan(20);
        expect(path.match(/M/g)).toHaveLength(dark.length);
    });
});
