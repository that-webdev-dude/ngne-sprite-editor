import { describe, expect, it } from "vitest";
import type { PixelBuffer } from "../../src/core/model";
import { bleed, hasTransparentTexels } from "../../src/engine/viewport/referenceBleed";

// Issue #14: before linear filtering, which interpolates straight alpha, the transparent texels
// of a reference take the alpha-weighted colour of their neighbours (SPEC §7.6).

function row(...texels: number[][]): PixelBuffer {
    return { width: texels.length, height: 1, data: new Uint8ClampedArray(texels.flat()) };
}

const texel = (image: PixelBuffer, x: number, y = 0) => [
    ...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4),
];

describe("reference bleed", () => {
    it("gives a transparent texel the alpha-weighted colour of its neighbours, alpha kept at 0", () => {
        const image = row([255, 0, 0, 255], [0, 0, 0, 0], [0, 0, 255, 85]);
        const bled = bleed(image);
        const red = Math.round((255 * 255) / 340);
        const blue = Math.round((255 * 85) / 340);
        expect(texel(bled, 1)).toEqual([red, 0, blue, 0]);
        // The others are unchanged, and so is the image given.
        expect(texel(bled, 0)).toEqual([255, 0, 0, 255]);
        expect(texel(bled, 2)).toEqual([0, 0, 255, 85]);
        expect(texel(image, 1)).toEqual([0, 0, 0, 0]);
    });

    it("reads the eight texels around, diagonals included, and nothing farther", () => {
        const data = new Uint8ClampedArray(4 * 3 * 4);
        // 4 × 3: yellow at (0, 0) only.
        data.set([240, 200, 40, 255], 0);
        const bled = bleed({ width: 4, height: 3, data });
        expect(texel(bled, 1, 1)).toEqual([240, 200, 40, 0]);
        expect(texel(bled, 1, 0)).toEqual([240, 200, 40, 0]);
        expect(texel(bled, 0, 1)).toEqual([240, 200, 40, 0]);
        // Two texels away: no neighbour that is not transparent, colour kept.
        expect(texel(bled, 2, 0)).toEqual([0, 0, 0, 0]);
        expect(texel(bled, 2, 2)).toEqual([0, 0, 0, 0]);
    });

    it("tells whether an image has a transparent texel", () => {
        expect(hasTransparentTexels(row([1, 2, 3, 255], [4, 5, 6, 1]))).toBe(false);
        expect(hasTransparentTexels(row([1, 2, 3, 255], [4, 5, 6, 0]))).toBe(true);
    });
});
