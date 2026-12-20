import { describe, expect, it } from "vitest";

import { stripePeriod, stripePolygons } from "./stripes.ts";

const HATCH = [
    { color: "#111", width: 7 },
    { color: "#2a2a2a", width: 3 },
];

function corners(points: string): [number, number][] {
    return points.split(" ").map((pair) => {
        const [x, y] = pair.split(",").map(Number);
        return [x ?? 0, y ?? 0];
    });
}

describe("stripes", () => {
    it("repeats along a horizontal line by period over sin(angle)", () => {
        expect(stripePeriod(HATCH, -62)).toBeCloseTo(10 / Math.sin((62 * Math.PI) / 180));
        expect(stripePeriod(HATCH, 90)).toBe(10);
    });

    it("draws one parallelogram per band per period across the box", () => {
        const polygons = stripePolygons(HATCH, -62, 200, 60);
        expect(polygons.length).toBeGreaterThan(20);
        for (const polygon of polygons) expect(corners(polygon.points)).toHaveLength(4);
        expect(new Set(polygons.map((p) => p.color))).toEqual(new Set(["#111", "#2a2a2a"]));
    });

    it("leaves no gap between neighbouring bands", () => {
        const [first, second] = stripePolygons(HATCH, -62, 100, 40);
        const a = corners(first?.points ?? "");
        const b = corners(second?.points ?? "");
        expect(a[2]?.[0]).toBeCloseTo(b[1]?.[0] ?? NaN);
        expect(a[3]?.[1]).toBeCloseTo(b[0]?.[1] ?? NaN);
    });

    it("draws upright stripes at 90 degrees and skips transparent bands", () => {
        const bands = [
            { color: "transparent", width: 5 },
            { color: "#ddd", width: 2 },
        ];
        const polygons = stripePolygons(bands, 90, 70, 10);
        expect(polygons).toHaveLength(10);
        const xs = corners(polygons[0]?.points ?? "").map(([x]) => x);
        expect(Math.min(...xs)).toBeCloseTo(5);
        expect(Math.max(...xs)).toBeCloseTo(7);
    });

    it("draws nothing before the box has a size", () => {
        expect(stripePolygons(HATCH, -62, 0, 40)).toEqual([]);
    });
});
