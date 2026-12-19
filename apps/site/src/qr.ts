/** A QR code as SVG path data, drawn at build time so the page needs no script for it. */
import QRCode from "qrcode";

export type Qr = { size: number; path: string };

export function qr(text: string): Qr {
    const code = QRCode.create(text, { errorCorrectionLevel: "M" });
    const { size, data } = code.modules;
    let path = "";
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            if (data[y * size + x]) path += `M${x} ${y}h1v1h-1z`;
        }
    }
    return { size, path };
}
