import { describe, expect, it } from "vitest";

import { division, divisionFor, nextDivision, shownDivision } from "./divisions.ts";

describe("divisionFor", () => {
    it("follows the table", () => {
        expect(divisionFor(999)).toBe("copper");
        expect(divisionFor(1000)).toBe("bronze");
        expect(divisionFor(1199)).toBe("bronze");
        expect(divisionFor(1200)).toBe("silver");
        expect(divisionFor(1400)).toBe("gold");
        expect(divisionFor(1600)).toBe("platinum");
        expect(divisionFor(1799)).toBe("platinum");
        expect(divisionFor(1800)).toBe("diamond");
        expect(divisionFor(2600)).toBe("diamond");
    });
});

describe("division with the demotion margin", () => {
    it("promotes on crossing the floor", () => {
        expect(division([1390, 1399, 1400])).toBe("gold");
    });

    it("keeps Gold until 1375", () => {
        expect(division([1410, 1380, 1375])).toBe("gold");
        expect(division([1410, 1374])).toBe("silver");
    });

    it("doesn't flip back and forth near a line", () => {
        expect(division([1395, 1401, 1390, 1399, 1385, 1398])).toBe("gold");
    });

    it("drops more than one division on a large fall, still with the margin", () => {
        expect(division([1610, 1180])).toBe("silver");
        expect(division([1610, 1174])).toBe("bronze");
    });

    it("starts from the first rating's division", () => {
        expect(division([1380])).toBe("silver");
        expect(division([])).toBeNull();
    });

    it("is hidden while provisional", () => {
        expect(shownDivision([1500], true)).toBeNull();
        expect(shownDivision([1500], false)).toBe("gold");
    });
});

describe("nextDivision", () => {
    it("shows the points to the next floor", () => {
        expect(nextDivision(1350, "silver")).toEqual({ division: "gold", needed: 50 });
        expect(nextDivision(1385, "gold")).toEqual({ division: "platinum", needed: 215 });
        expect(nextDivision(1900, "diamond")).toBeNull();
    });
});
