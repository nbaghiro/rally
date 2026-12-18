/**
 * The Rally mark: two slanted plates, the other player behind on the left and you in front on
 * the right, on a 34 by 24 grid. From the logo in .scratchpad/rally/index.html.
 */
export const MARK = {
    width: 34,
    height: 24,
    them: "M9 0h11L13 24H2z",
    you: "M22 0h12l-7 24H15z",
} as const;

export function markSvg(colours: { them: string; you: string }, size = 34): string {
    const height = (size * MARK.height) / MARK.width;
    return (
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${MARK.width} ${MARK.height}" ` +
        `width="${size}" height="${+height.toFixed(2)}">` +
        `<path d="${MARK.them}" fill="${colours.them}"/>` +
        `<path d="${MARK.you}" fill="${colours.you}"/></svg>\n`
    );
}
