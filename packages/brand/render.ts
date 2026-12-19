// Writes the Rally mark's SVGs in packages/brand/svg and renders every PNG from them: the app's
// iOS icons, Android adaptive layers, splash and web favicon, the site's favicons, touch icon and
// 1200 by 630 social image, and the admin favicon. It also copies the fonts to the app and the
// site, and writes the app's sounds. Run from anywhere: pnpm brand (needs rsvg-convert and
// ImageMagick's magick).
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import opentype from "opentype.js";

import { MARK, markSvg } from "./src/mark.ts";
import { SOUND_NAMES, wav } from "./src/sounds.ts";
import { COLOR, FONT, FONT_FILES } from "./src/tokens.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const SVG = join(HERE, "svg");
const FONTS = join(HERE, "fonts");
const APP = join(ROOT, "apps/app/assets");
const SITE = join(ROOT, "apps/site/public");
const ADMIN = join(ROOT, "apps/admin/public");

const { ink: INK, white: WHITE, signal: SIGNAL, muted: MUTED } = COLOR;

function svg(width: number, height: number, body: string): string {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>\n`;
}

type Plates = { them: string; you: string; themOpacity?: number };

/** The two plates in a box of `width`, with the top-left corner at x, y. */
function plates(x: number, y: number, width: number, colours: Plates): string {
    const scale = width / MARK.width;
    const fade = colours.themOpacity === undefined ? "" : ` fill-opacity="${colours.themOpacity}"`;
    return (
        `<g transform="translate(${x} ${y}) scale(${scale})">` +
        `<path d="${MARK.them}" fill="${colours.them}"${fade}/>` +
        `<path d="${MARK.you}" fill="${colours.you}"/></g>`
    );
}

/** The mark centred in a square of `size`, `share` of it wide. */
function centred(size: number, share: number, colours: Plates): string {
    const width = size * share;
    const height = (width * MARK.height) / MARK.width;
    return plates((size - width) / 2, (size - height) / 2, width, colours);
}

const ON_WHITE: Plates = { them: INK, you: SIGNAL };
const ON_INK: Plates = { them: WHITE, you: SIGNAL };

// Text is set as outlines from the embedded fonts, so it renders the same on any machine.
const faces = new Map<string, opentype.Font>();
function face(name: string): opentype.Font {
    let font = faces.get(name);
    if (!font) {
        const file = readFileSync(join(FONTS, `${name}.ttf`));
        font = opentype.parse(
            file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
        );
        faces.set(name, font);
    }
    return font;
}

type TextOptions = {
    font: string;
    size: number;
    x: number;
    y: number;
    fill: string;
    tracking?: number;
};

function width(line: string, { font, size, tracking = 0 }: TextOptions): number {
    return face(font).getAdvanceWidth(line, size, { letterSpacing: tracking });
}

function text(line: string, options: TextOptions): string {
    const { font, size, x, y, fill, tracking = 0 } = options;
    const d = face(font).getPath(line, x, y, size, { letterSpacing: tracking }).toPathData(2);
    return `<path d="${d}" fill="${fill}"/>`;
}

/** The logo as the site's nav draws it: the mark, a 10 px gap, then RALLY in Kanit Black italic. */
function wordmark(x: number, y: number, size: number, ink: string, colours: Plates): string {
    const markWidth = size * 1.3;
    const markHeight = (markWidth * MARK.height) / MARK.width;
    const name: TextOptions = {
        font: FONT.display900,
        size,
        x: x + markWidth + size * 0.4,
        y: y + size * 0.86,
        fill: ink,
        tracking: 0.01,
    };
    return plates(x, y + (size - markHeight) / 2, markWidth, colours) + text("RALLY", name);
}

function wordmarkWidth(size: number): number {
    const name = { font: FONT.display900, size, x: 0, y: 0, fill: INK, tracking: 0.01 };
    return Math.ceil(size * 1.7 + width("RALLY", name));
}

const svgs: Record<string, string> = {
    mark: markSvg(ON_WHITE, 340),
    "mark-on-ink": markSvg(ON_INK, 340),
    wordmark: svg(wordmarkWidth(48), 52, wordmark(0, 2, 48, INK, ON_WHITE)),
    "wordmark-on-ink": svg(wordmarkWidth(48), 52, wordmark(0, 2, 48, WHITE, ON_INK)),
    favicon: svg(
        32,
        32,
        `<rect width="32" height="32" rx="7" fill="${INK}"/>${centred(32, 0.78, ON_INK)}`,
    ),
    icon: svg(
        1024,
        1024,
        `<rect width="1024" height="1024" fill="${INK}"/>${centred(1024, 0.62, ON_INK)}`,
    ),
    // iOS draws the dark and tinted icons on its own background, so these have none.
    "icon-dark": svg(1024, 1024, centred(1024, 0.62, ON_INK)),
    "icon-tinted": svg(
        1024,
        1024,
        centred(1024, 0.62, { them: WHITE, you: WHITE, themOpacity: 0.55 }),
    ),
    // Android shows the middle 72 of 108 dp, and masks it to a circle at the smallest.
    "adaptive-foreground": svg(432, 432, centred(432, 0.5, ON_INK)),
    "adaptive-monochrome": svg(
        432,
        432,
        centred(432, 0.5, { them: WHITE, you: WHITE, themOpacity: 0.55 }),
    ),
    splash: svg(512, 512, centred(512, 1, ON_WHITE)),
};

mkdirSync(SVG, { recursive: true });
for (const [name, body] of Object.entries(svgs)) writeFileSync(join(SVG, `${name}.svg`), body);

const work = mkdtempSync(join(tmpdir(), "rally-brand-"));

type RenderOptions = { opaque?: boolean; height?: number; background?: string };

/** Renders an SVG to a PNG. Opaque output drops alpha, as App Store icons must. */
function render(source: string, size: number, out: string, options: RenderOptions = {}): void {
    const { opaque = false, height = size, background = INK } = options;
    const raw = join(work, `render-${size}x${height}.png`);
    execFileSync("rsvg-convert", ["-w", String(size), "-h", String(height), "-o", raw, source]);
    const flatten = opaque
        ? [
              "-background",
              background,
              "-alpha",
              "remove",
              "-alpha",
              "off",
              "-define",
              "png:color-type=2",
          ]
        : [];
    execFileSync("magick", [raw, ...flatten, "-strip", out]);
}

const brandFile = (name: string) => join(SVG, `${name}.svg`);

mkdirSync(join(APP, "fonts"), { recursive: true });
render(brandFile("icon"), 1024, join(APP, "icon.png"), { opaque: true });
render(brandFile("icon-dark"), 1024, join(APP, "icon-dark.png"));
render(brandFile("icon-tinted"), 1024, join(APP, "icon-tinted.png"));
render(brandFile("adaptive-foreground"), 1024, join(APP, "adaptive-foreground.png"));
render(brandFile("adaptive-monochrome"), 1024, join(APP, "adaptive-monochrome.png"));
render(brandFile("splash"), 512, join(APP, "splash.png"));
render(brandFile("favicon"), 48, join(APP, "favicon.png"));

mkdirSync(join(SITE, "fonts"), { recursive: true });
copyFileSync(brandFile("favicon"), join(SITE, "favicon.svg"));
render(brandFile("icon"), 180, join(SITE, "apple-touch-icon.png"), { opaque: true });
const sizes = [16, 32, 48].map((size) => {
    const out = join(work, `favicon-${size}.png`);
    render(brandFile("favicon"), size, out);
    return out;
});
execFileSync("magick", [...sizes, join(SITE, "favicon.ico")]);

mkdirSync(ADMIN, { recursive: true });
copyFileSync(brandFile("favicon"), join(ADMIN, "favicon.svg"));

for (const font of FONT_FILES) {
    copyFileSync(join(FONTS, `${font}.ttf`), join(APP, "fonts", `${font}.ttf`));
    copyFileSync(join(FONTS, `${font}.ttf`), join(SITE, "fonts", `${font}.ttf`));
}

// The social image follows the site's hero: the logo and headline on white with the orange
// marker under "same sums", and the orange field on the right with a large faint 20 and the
// three dash stripes.
const HEAD = { font: FONT.display900, size: 74, x: 72, fill: INK, tracking: -0.045 };
const lines = ["Race a real player", "through the"];
const marked = "same sums";
const markedWidth = width(marked, { ...HEAD, y: 0 });
const lastY = 236 + 2 * 70;
const og = svg(
    1200,
    630,
    `<rect width="1200" height="630" fill="${WHITE}"/>
<g><path d="M${1200 - 540 + 540 * 0.22} 0H1200V630H${1200 - 540}Z" fill="${SIGNAL}"/>
${text("20", { font: FONT.display900, size: 520, x: 760, y: 640, fill: WHITE, tracking: -0.06 }).replace("/>", ' fill-opacity=".12"/>')}
<g transform="translate(1000 120) skewX(-24)">
  <rect x="0" y="0" width="140" height="10" rx="2" fill="${WHITE}"/>
  <rect x="30" y="20" width="90" height="10" rx="2" fill="${INK}"/>
  <rect x="60" y="40" width="56" height="10" rx="2" fill="${INK}"/>
</g></g>
${wordmark(72, 64, 34, INK, ON_WHITE)}
${lines.map((line, i) => text(line, { ...HEAD, y: 236 + i * 70 })).join("\n")}
<rect x="${72 - 6}" y="${lastY - 74 * 0.04 - 74 * 0.42}" width="${markedWidth + 16}" height="${74 * 0.42}" fill="${SIGNAL}" transform="skewX(-14) translate(${lastY * Math.tan((14 * Math.PI) / 180)} 0)"/>
${text(marked, { ...HEAD, y: lastY })}
${text("Live mental-maths duels.", { font: FONT.sans500, size: 24, x: 74, y: 522, fill: MUTED })}
${text("Your first one needs no account.", { font: FONT.sans500, size: 24, x: 74, y: 556, fill: MUTED })}`,
);
const ogSource = join(work, "og.svg");
writeFileSync(ogSource, og);
render(ogSource, 1200, join(SITE, "og.png"), { opaque: true, height: 630, background: WHITE });

mkdirSync(join(APP, "sounds"), { recursive: true });
for (const name of SOUND_NAMES) writeFileSync(join(APP, "sounds", `${name}.wav`), wav(name));

process.stdout.write(`Rendered the brand into ${SVG}, ${APP}, ${SITE} and ${ADMIN}\n`);
