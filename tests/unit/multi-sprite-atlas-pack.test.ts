import { describe, expect, it } from "vitest";
import { packSkyline } from "../../src/core/combinedExport";
import { MAX_ATLAS_SIDE, pack } from "../../src/core/export";
import type { PackedRect } from "../../src/core/export";
import { createPixelBuffer, cropPixels } from "../../src/core/pixels";
import type { PixelBuffer } from "../../src/core/pixels";
import { errorOf, grid, noise, show } from "./se-050-support";

// The packed layout of the combined export (SPEC §9.4): rectangles of different sizes on a
// skyline, without the uniform cell of the grid.

/** Frames of the sizes of a typical game: characters, enemies, items and effects. */
function mixedFrames(): PixelBuffer[] {
    const sizes: [number, number][] = [
        [64, 64],
        [64, 64],
        [32, 48],
        [32, 48],
        [32, 48],
        [16, 16],
        [16, 16],
        [16, 16],
        [16, 16],
        [24, 8],
        [24, 8],
        [8, 8],
        [8, 8],
        [8, 8],
        [8, 8],
        [8, 8],
        [48, 12],
        [10, 30],
    ];
    return sizes.map(([w, h], index) => noise(w, h, index));
}

/** A rect with its gutter and padding: the box no other rect's box may overlap. */
function boxOf(rect: PackedRect, padding: number, extrude: number) {
    return {
        left: rect.x - extrude,
        top: rect.y - extrude,
        right: rect.x + rect.w + extrude + padding,
        bottom: rect.y + rect.h + extrude + padding,
    };
}

describe("multi-sprite atlas, packed layout", () => {
    it("packs mixed sizes into a smaller atlas than the uniform grid", () => {
        const frames = mixedFrames();
        const packed = packSkyline(frames, { padding: 1 });
        const uniform = pack(frames, { layout: "grid", padding: 1 });

        const area = (atlas: PixelBuffer) => atlas.width * atlas.height;
        expect(area(packed.atlas)).toBeLessThan(area(uniform.atlas));
        // The grid makes every cell 64×64: 5 columns × 4 rows of 65 px, + 1.
        expect([uniform.atlas.width, uniform.atlas.height]).toEqual([326, 261]);
        expect(area(packed.atlas)).toBeLessThan(area(uniform.atlas) / 2);
    });

    it("gives each rectangle the pixels, offsets and sizes pack gives it, without overlaps", () => {
        const frames = mixedFrames();
        for (const [padding, extrude, trim] of [
            [0, 0, false],
            [1, 0, false],
            [3, 2, true],
            [8, 1, false],
        ] as const) {
            const { atlas, rects } = packSkyline(frames, { padding, extrude, trim });
            expect(rects.map((rect) => rect.frameIndices)).toEqual(frames.map((_, i) => [i]));
            rects.forEach((rect, index) => {
                const alone = pack([frames[index]], { padding: 0, extrude, trim }).rects[0];
                const { x, y } = rect;
                const geometry = (r: PackedRect) => [
                    r.w,
                    r.h,
                    r.sourceW,
                    r.sourceH,
                    r.offsetX,
                    r.offsetY,
                    r.contentW,
                    r.contentH,
                ];
                expect(geometry(rect)).toEqual(geometry(alone));
                // The rectangle and its gutter hold what pack puts in its own atlas.
                const block = pack([frames[index]], { padding: 0, extrude, trim }).atlas;
                const placed = cropPixels(atlas, {
                    x: x - extrude,
                    y: y - extrude,
                    width: block.width,
                    height: block.height,
                });
                expect(placed.data).toEqual(block.data);
                // Inside the atlas with `padding` to spare at every border.
                const box = boxOf(rect, padding, extrude);
                expect(box.left).toBeGreaterThanOrEqual(padding);
                expect(box.top).toBeGreaterThanOrEqual(padding);
                expect(box.right).toBeLessThanOrEqual(atlas.width);
                expect(box.bottom).toBeLessThanOrEqual(atlas.height);
            });
            const boxes = rects.map((rect) => boxOf(rect, padding, extrude));
            boxes.forEach((a, i) =>
                boxes.slice(i + 1).forEach((b, j) => {
                    const apart =
                        a.right <= b.left ||
                        b.right <= a.left ||
                        a.bottom <= b.top ||
                        b.bottom <= a.top;
                    expect(apart, `boxes ${i} and ${i + 1 + j} at ${padding}/${extrude}`).toBe(
                        true,
                    );
                }),
            );
        }
    });

    it("places boxes tallest first, each where its far edge is lowest, then leftmost", () => {
        // Boxes with padding 1: 5×5 for the 4×4 frame, 3×3 for each 2×2 one. Their area is
        // 52; of the widths tried, 8 gives the least atlas, 9 × 9 (11 gives 12 × 7).
        // The big box goes first, at (0, 0) of the bin; the first small one beside it at
        // (5, 0); the second on top of that at (5, 3), whose far edge 6 is lower than 8 at
        // (0, 5); the third at (0, 5), end 8, before (5, 6), end 9. The atlas adds the
        // padding before every box.
        const big = createPixelBuffer(4, 4, 0x112233ff);
        const small = [1, 2, 3].map((seed) => noise(2, 2, seed));
        const { atlas, rects } = packSkyline([small[0], big, small[1], small[2]], {
            padding: 1,
            mergeDuplicates: false,
        });

        expect(rects.map(({ x, y }) => [x, y])).toEqual([
            [6, 1],
            [1, 1],
            [6, 4],
            [1, 6],
        ]);
        expect([atlas.width, atlas.height]).toEqual([9, 9]);
    });

    it("lays the padding of a grid between and around the rectangles", () => {
        // Two 3×3 boxes side by side or stacked both give 28 px; the narrower atlas wins.
        const frames = [grid("AB", "CD"), grid("EF", "GH")];
        const { atlas } = packSkyline(frames, { padding: 1, mergeDuplicates: false });

        expect(show(atlas)).toEqual(["....", ".AB.", ".CD.", "....", ".EF.", ".GH.", "...."]);
    });

    it("merges identical frames, also of different sources, into one rectangle", () => {
        const a = noise(6, 6, 7);
        const copy = { width: 6, height: 6, data: a.data.slice() };
        const other = noise(6, 6, 8);
        const { rects } = packSkyline([a, other, copy, a]);

        expect(rects.map((rect) => rect.frameIndices)).toEqual([[0, 2, 3], [1]]);
        const apart = packSkyline([a, other, copy, a], { mergeDuplicates: false }).rects;
        expect(apart.map((rect) => rect.frameIndices)).toEqual([[0], [1], [2], [3]]);
    });

    it("is deterministic: the same frames and options give the same bytes", () => {
        const first = packSkyline(mixedFrames(), { padding: 2, extrude: 1, trim: true });
        const second = packSkyline(mixedFrames(), { padding: 2, extrude: 1, trim: true });

        expect(second.atlas.data).toEqual(first.atlas.data);
        expect(second.rects).toEqual(first.rects);
    });

    it("refuses what pack refuses, in pack's words", () => {
        expect(errorOf(() => packSkyline([])).code).toBe("no-frames");
        expect(errorOf(() => packSkyline([noise(2, 2, 1)], { padding: 9 })).message).toBe(
            errorOf(() => pack([noise(2, 2, 1)], { padding: 9 })).message,
        );
        expect(errorOf(() => packSkyline([noise(2, 2, 1)], { extrude: 3 })).code).toBe("options");
        const broken = { width: 3, height: 3, data: new Uint8ClampedArray(4) };
        const frame = errorOf(() => packSkyline([noise(2, 2, 1), broken]));
        expect([frame.code, frame.message]).toEqual([
            "frame",
            "Frame 1 is not a valid pixel buffer.",
        ]);
    });

    it("refuses an atlas over 8192 px a side, naming the limit and the size it needs", () => {
        // 50 frames of 1024×1024 at padding 1: 7 boxes of 1025 fit in a row, and 8 rows do
        // not fit in a column, as on the grid.
        const frame = createPixelBuffer(1024, 1024, 0x336699ff);
        const frames = new Array<PixelBuffer>(50).fill(frame);
        const error = errorOf(() => packSkyline(frames, { padding: 1, mergeDuplicates: false }));

        expect(error.code).toBe("atlas-size");
        expect(error.message).toMatch(
            /^The atlas needs \d+x\d+ px; the limit is 8192 px per side\.$/,
        );
        const required = error.required ?? { width: 0, height: 0 };
        expect(Math.max(required.width, required.height)).toBeGreaterThan(MAX_ATLAS_SIDE);
        // 49 fit: 7 × 1025 + 1 on each side.
        const fits = packSkyline(frames.slice(1), { padding: 1, mergeDuplicates: false });
        expect([fits.atlas.width, fits.atlas.height]).toEqual([7176, 7176]);
    });

    it("refuses an atlas over the caller's byte limit before allocating it", () => {
        const error = errorOf(() => packSkyline(mixedFrames(), {}, { maxBytes: 1000 }));
        expect(error.code).toBe("memory");
        expect(error.required).toBeDefined();
    });
});
