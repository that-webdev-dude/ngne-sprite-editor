import type { PixelBuffer } from "../../core/model";

// Colour for the transparent texels of a reference drawn with linear filtering (issue #14).
// NGNE interpolates straight-alpha texels before it premultiplies them (`TextureSampling`), so
// a transparent texel's colour, black in most PNGs, leaks into the colour of its translucent and
// opaque neighbours at magnification and darkens their edges. A transparent texel given the
// colour of its neighbours leaks that colour instead, which is what an interpolation in
// premultiplied alpha shows. Only alpha 0 texels change; their alpha stays 0.

const transparentTexels = new WeakMap<PixelBuffer, boolean>();

/** True when the image has a texel with alpha 0. Read once per image. */
export function hasTransparentTexels(image: PixelBuffer): boolean {
    let known = transparentTexels.get(image);
    if (known === undefined) {
        known = false;
        const { data } = image;
        for (let at = 3; at < data.length; at += 4) {
            if (data[at] === 0) {
                known = true;
                break;
            }
        }
        transparentTexels.set(image, known);
    }
    return known;
}

/**
 * The alpha-weighted mean colour of the texels around (`x`, `y`) that are not transparent, the
 * texel itself included; null when there is none.
 */
function neighbourColour(image: PixelBuffer, x: number, y: number): number[] | null {
    const { width, height, data } = image;
    let r = 0;
    let g = 0;
    let b = 0;
    let a = 0;
    const bottom = Math.min(height - 1, y + 1);
    const right = Math.min(width - 1, x + 1);
    for (let ny = Math.max(0, y - 1); ny <= bottom; ny++) {
        for (let nx = Math.max(0, x - 1); nx <= right; nx++) {
            const near = (ny * width + nx) * 4;
            const alpha = data[near + 3]!;
            r += data[near]! * alpha;
            g += data[near + 1]! * alpha;
            b += data[near + 2]! * alpha;
            a += alpha;
        }
    }
    return a === 0 ? null : [Math.round(r / a), Math.round(g / a), Math.round(b / a)];
}

/**
 * A copy of `image` in which every texel with alpha 0 takes the alpha-weighted mean colour of
 * its non-transparent neighbours (the eight around it), alpha unchanged. A transparent texel
 * with no such neighbour keeps its colour: linear filtering at a minification down to half
 * size, or any magnification, reads no texel farther away.
 */
export function bleed(image: PixelBuffer): PixelBuffer {
    const { width, height, data } = image;
    const out = new Uint8ClampedArray(data);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const at = (y * width + x) * 4;
            if (data[at + 3] !== 0) continue;
            const colour = neighbourColour(image, x, y);
            if (colour) out.set(colour, at);
        }
    }
    return { width, height, data: out };
}
