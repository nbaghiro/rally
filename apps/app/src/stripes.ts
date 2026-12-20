/** The geometry of the design's slanted stripes, drawn by the kit's `Stripes`. */

export type Band = { color: string; width: number };

/** How far stripes at an angle repeat along a horizontal line, so a drift can loop seamlessly. */
export function stripePeriod(bands: readonly Band[], angle = -62): number {
    const period = bands.reduce((sum, band) => sum + band.width, 0);
    const sin = Math.abs(Math.sin((angle * Math.PI) / 180));
    return sin < 0.01 ? period : period / sin;
}

/**
 * The stripe polygons for a box, as a CSS `repeating-linear-gradient(angle, bands)` draws them.
 * Each band in each period is one parallelogram, long enough to cross the box; the SVG clips it.
 */
export function stripePolygons(
    bands: readonly Band[],
    angle: number,
    width: number,
    height: number,
): { points: string; color: string }[] {
    const period = bands.reduce((sum, band) => sum + band.width, 0);
    if (period <= 0 || width <= 0 || height <= 0) return [];
    const rad = (angle * Math.PI) / 180;
    // n runs along the gradient (CSS: 0deg points up, angles turn clockwise); u runs along a stripe.
    const n = { x: Math.sin(rad), y: -Math.cos(rad) };
    const u = { x: -n.y, y: n.x };
    const corners = [0, width].flatMap((x) => [0, height].map((y) => x * n.x + y * n.y));
    const low = Math.floor((Math.min(...corners) + 1e-6) / period) * period;
    const high = Math.max(...corners);
    const reach = width + height;
    const at = (d: number, t: number) =>
        `${(d * n.x + t * u.x).toFixed(2)},${(d * n.y + t * u.y).toFixed(2)}`;
    const out: { points: string; color: string }[] = [];
    for (let start = low; start < high; start += period) {
        let d = start;
        for (const band of bands) {
            const end = d + band.width;
            if (band.color !== "transparent") {
                out.push({
                    color: band.color,
                    points: [at(d, -reach), at(d, reach), at(end, reach), at(end, -reach)].join(
                        " ",
                    ),
                });
            }
            d = end;
        }
    }
    return out;
}
