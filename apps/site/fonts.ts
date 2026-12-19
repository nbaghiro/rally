// `pnpm --filter site fonts`: cuts each brand font in public/fonts down to the characters the site
// uses and writes it as WOFF2 beside the TTF that `pnpm brand` copies. Kanit carries Thai, which
// the site never shows, so its files shrink the most. Run it again after `pnpm brand`.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// @ts-expect-error subset-font ships no type declarations.
import subsetFont from "subset-font";

const FONTS = join(import.meta.dirname, "public", "fonts");

// Printable ASCII, Latin-1 and the punctuation and maths signs the pages use.
const ascii = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join("");
const latin1 = Array.from({ length: 96 }, (_, i) => String.fromCharCode(160 + i)).join("");
const TEXT = `${ascii}${latin1}‘’“”–—…•·→←↑↓−×÷≈≤≥±€£₹`;

type Subset = (font: Buffer, text: string, options: { targetFormat: string }) => Promise<Buffer>;
const subset = subsetFont as Subset;

for (const file of readdirSync(FONTS).filter((name) => name.endsWith(".ttf"))) {
    const source = readFileSync(join(FONTS, file));
    const woff2 = await subset(source, TEXT, { targetFormat: "woff2" });
    const target = file.replace(/\.ttf$/, ".woff2");
    writeFileSync(join(FONTS, target), woff2);
    process.stdout.write(`${target}: ${source.length} → ${woff2.length} bytes\n`);
}
