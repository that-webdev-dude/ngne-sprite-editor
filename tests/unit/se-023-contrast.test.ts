import { describe, expect, it } from "vitest";
import { TAG_COLOURS } from "../../src/app/timeline/tagDialogs";
import { labelColourOn } from "@ngne/editor-ui/colour";

// SE-023: the label of a tag's span is black or white, whichever contrasts more with the span's
// colour (DESIGN §3.1), and so at least 4.5:1 against it (WCAG 2.1 AA for normal text).

/**
 * WCAG 2.1 contrast of `colour` (0xRRGGBBAA) with black or white, written out here apart from
 * the module under test, so a mistake there is not measured with itself.
 */
function referenceContrast(colour: number, label: "black" | "white"): number {
    const channel = (shift: number) => {
        const value = Math.floor(colour / 2 ** shift) % 256;
        const c = value / 255;
        return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    const luminance = 0.2126 * channel(24) + 0.7152 * channel(16) + 0.0722 * channel(8);
    return label === "black" ? (luminance + 0.05) / 0.05 : 1.05 / (luminance + 0.05);
}

/** The contrast of the label the tag bar draws on `colour`. */
function labelContrast(colour: number): number {
    return referenceContrast(colour, labelColourOn(colour));
}

describe("contrast of a tag's label against its span", () => {
    it("is at least 4.5:1 on every colour of a 32-level grid, and on the preset tag colours", () => {
        let lowest = Infinity;
        const levels = Array.from({ length: 32 }, (_, index) => Math.round((index * 255) / 31));
        for (const r of levels) {
            for (const g of levels) {
                for (const b of levels) {
                    const colour = ((r << 24) | (g << 16) | (b << 8) | 0xff) >>> 0;
                    lowest = Math.min(lowest, labelContrast(colour));
                }
            }
        }
        expect(lowest).toBeGreaterThanOrEqual(4.5);
        for (const { name, color } of TAG_COLOURS) {
            expect(labelContrast(color), name).toBeGreaterThanOrEqual(4.5);
        }
    });
});
