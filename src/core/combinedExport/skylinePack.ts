import { defaultExportSettings } from "../model";
import { blitPixels, createPixelBuffer } from "../pixels";
import type { PixelBuffer } from "../pixels";
import { pack } from "../export/pack";
import type { PackLimits, PackOptions, PackResult, PackedRect } from "../export/pack";
import { MAX_ATLAS_SIDE, PackError } from "../export/packErrors";

// The packed layout of the combined export (SPEC §9.4, §9.8): rectangles of different sizes
// placed by a skyline, bottom-left first, as described in J. Jylänki, "A Thousand Ways to
// Pack the Bin – A Practical Approach to Two-Dimensional Rectangle Bin Packing" (2010),
// without its waste map. Written from that description; no packer's code was read.
//
// Each frame is cut by `pack` itself, one frame at a time and with no padding: its block is
// the frame's rectangle with its extrude gutter, exactly as `pack` makes it. `pack` is left
// as it is, so the grid, row and column layouts keep their output.

/** The options of the packed layout: those of `pack` but the layout. */
export type PackedLayoutOptions = Omit<PackOptions, "layout">;

/** A cut frame: its rectangle with the gutter around it, and where the rectangle lies. */
interface Block {
    /** The rectangle, `extrude` pixels in from each side of `pixels`. */
    pixels: PixelBuffer;
    rect: PackedRect;
}

/** A run of the skyline: from `x`, `width` pixels wide, at the height `y`. */
interface Segment {
    x: number;
    y: number;
    width: number;
}

/** Where each item went in a bin of one width, and how much of the bin was used. */
interface Placement {
    xs: number[];
    ys: number[];
    usedW: number;
    usedH: number;
}

/** Multiples of √(area) tried as the bin width, beside the narrowest and widest allowed. */
const WIDTH_FACTORS = [1, 1.1, 1.2, 1.35, 1.5, 1.75, 2];

/** A transparent 1 × 1 frame, to have `pack` check the options before anything else. */
const PROBE: PixelBuffer = { width: 1, height: 1, data: new Uint8ClampedArray(4) };

/** The options with the defaults of SPEC §9.4. Throws the `options` error of `pack`. */
function resolveOptions(options: Partial<PackedLayoutOptions>): PackedLayoutOptions {
    const defaults = defaultExportSettings();
    const resolved: PackedLayoutOptions = {
        padding: options.padding ?? defaults.padding,
        extrude: options.extrude ?? defaults.extrude,
        trim: options.trim ?? defaults.trim,
        mergeDuplicates: options.mergeDuplicates ?? defaults.mergeDuplicates,
    };
    // `pack` checks the ranges and reports them in its own words.
    pack([PROBE], { ...resolved, layout: "grid" });
    return resolved;
}

/** The block of one frame: `pack` on that frame alone, without padding or merging. */
function blockOf(frame: PixelBuffer, index: number, options: PackedLayoutOptions): Block {
    const { extrude, trim } = options;
    try {
        const { atlas, rects } = pack([frame], {
            layout: "grid",
            padding: 0,
            extrude,
            trim,
            mergeDuplicates: false,
        });
        return { pixels: atlas, rect: { ...rects[0], frameIndices: [index] } };
    } catch (error) {
        if (error instanceof PackError && error.code === "frame") {
            throw new PackError("frame", `Frame ${index} is not a valid pixel buffer.`);
        }
        throw error;
    }
}

/** A hash of a block's bytes: it only narrows the search for a twin. */
function bytesHash(data: Uint8ClampedArray): number {
    let hash = 0;
    for (const byte of data) hash = (Math.imul(hash, 31) + byte) | 0;
    return hash >>> 0;
}

function sameBytes(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
}

/**
 * One block per group of identical frames, in the order of each group's first frame. Two
 * frames are identical, as `pack` merges them, when their source size, offsets and rectangle
 * agree and the rectangle holds the same pixels: then their blocks have the same bytes.
 */
function mergeBlocks(blocks: readonly Block[]): Block[] {
    const kept: Block[] = [];
    const byKey = new Map<string, Block[]>();
    for (const block of blocks) {
        const { sourceW, sourceH, offsetX, offsetY, w, h } = block.rect;
        const key = `${sourceW},${sourceH},${offsetX},${offsetY},${w},${h},${bytesHash(block.pixels.data)}`;
        const alike = byKey.get(key) ?? [];
        const twin = alike.find((other) => sameBytes(other.pixels.data, block.pixels.data));
        if (twin) {
            twin.rect.frameIndices.push(...block.rect.frameIndices);
        } else {
            byKey.set(key, [...alike, block]);
            kept.push(block);
        }
    }
    return kept;
}

/**
 * The skyline bottom-left placement of items of these sizes, taken in `order`, in a bin
 * `binWidth` wide and as tall as they need: each rests on the skyline where its far edge
 * `y + h` is lowest (y grows downwards), and of those positions the leftmost. Each item is
 * at most `binWidth` wide.
 */
function placeOnSkyline(
    widths: readonly number[],
    heights: readonly number[],
    order: readonly number[],
    binWidth: number,
): Placement {
    const skyline: Segment[] = [{ x: 0, y: 0, width: binWidth }];
    const xs = new Array<number>(widths.length).fill(0);
    const ys = new Array<number>(widths.length).fill(0);
    let usedW = 0;
    let usedH = 0;
    for (const item of order) {
        const w = widths[item];
        const h = heights[item];
        let bestIndex = -1;
        let bestY = 0;
        let bestEnd = Infinity;
        for (let start = 0; start < skyline.length; start++) {
            const x = skyline[start].x;
            if (x + w > binWidth) break;
            // The item rests on the highest run it spans.
            let y = 0;
            let covered = 0;
            let run = start;
            while (covered < w) {
                y = Math.max(y, skyline[run].y);
                covered += skyline[run].width;
                run++;
            }
            // Strictly lower only: of equal ends the leftmost, found first, stays.
            if (y + h < bestEnd) {
                bestIndex = start;
                bestY = y;
                bestEnd = y + h;
            }
        }
        const x = skyline[bestIndex].x;
        xs[item] = x;
        ys[item] = bestY;
        usedW = Math.max(usedW, x + w);
        usedH = Math.max(usedH, bestEnd);
        raiseSkyline(skyline, bestIndex, x, w, bestEnd);
    }
    return { xs, ys, usedW, usedH };
}

/**
 * Puts a run from `x`, `w` wide, at height `top` in place of what the skyline had there,
 * starting at the run `index`, and joins neighbouring runs of one height.
 */
function raiseSkyline(skyline: Segment[], index: number, x: number, w: number, top: number): void {
    const end = x + w;
    let next = index;
    while (next < skyline.length && skyline[next].x + skyline[next].width <= end) next++;
    // The run `next`, if any, reaches past the item: it keeps the part beyond it.
    if (next < skyline.length && skyline[next].x < end) {
        const run = skyline[next];
        run.width -= end - run.x;
        run.x = end;
    }
    skyline.splice(index, next - index, { x, y: top, width: w });
    for (let run = skyline.length - 1; run > 0; run--) {
        if (skyline[run].y === skyline[run - 1].y) {
            skyline[run - 1].width += skyline[run].width;
            skyline.splice(run, 1);
        }
    }
}

/** The bin widths tried for boxes of these sizes, ascending and without repeats. */
function candidateWidths(widths: readonly number[], heights: readonly number[], padding: number) {
    let area = 0;
    let widest = 0;
    let total = 0;
    widths.forEach((w, item) => {
        area += w * heights[item];
        widest = Math.max(widest, w);
        total += w;
    });
    const most = Math.max(widest, Math.min(total, MAX_ATLAS_SIDE - padding));
    const clamp = (width: number) => Math.min(most, Math.max(widest, width));
    const root = Math.sqrt(area);
    const tried = new Set([widest, most, ...WIDTH_FACTORS.map((f) => clamp(Math.ceil(root * f)))]);
    return [...tried].sort((a, b) => a - b);
}

/** A transparent atlas. Any failure to allocate it is the `memory` error. */
function allocateAtlas(width: number, height: number): PixelBuffer {
    try {
        return createPixelBuffer(width, height);
    } catch (cause) {
        throw new PackError(
            "memory",
            `An atlas of ${width}x${height} px is too large to allocate.`,
            {
                cause,
            },
        );
    }
}

/**
 * Packs frames of any sizes into one atlas with the packed layout (SPEC §9.4): `pack` with
 * a placement of its own in place of the uniform grid.
 *
 * - Rectangles, trim, extrude and merging are those of `pack`: each frame is cut by `pack`
 *   on its own, so a rectangle and its gutter hold the same pixels as in a grid atlas.
 *   Merging also joins frames of different sources that are identical.
 * - Each rectangle takes a box of `w + 2·extrude + padding` by `h + 2·extrude + padding`;
 *   the boxes are placed from (`padding`, `padding`), so `padding` transparent pixels lie
 *   between the gutters of two neighbours and at every border of the atlas.
 * - Placement order: boxes by height, tallest first, then by width, widest first, then by
 *   their first frame. Each takes the place on the skyline where its far edge is lowest,
 *   and of those the leftmost.
 * - Atlas width: the skyline is laid at each candidate width (√ of the boxes' area times 1,
 *   1.1, 1.2, 1.35, 1.5, 1.75 and 2, the widest box, and the widest atlas allowed, each kept
 *   between the widest box and the boxes side by side); the atlas is cut to what the boxes
 *   use. Of the results within `MAX_ATLAS_SIDE`, the one of least area wins, then of the
 *   shorter longer side, then the narrower.
 * - Deterministic: the same frames and options give the same atlas and rectangles.
 *
 * `rects` are in the order of the first frame each serves. Throws `PackError` as `pack`
 * does ("options", "no-frames", "frame", "atlas-size" with the smallest size found in
 * `required`, "memory").
 */
export function packSkyline(
    frames: readonly PixelBuffer[],
    options: Partial<PackedLayoutOptions> = {},
    limits: PackLimits = {},
): PackResult {
    const resolved = resolveOptions(options);
    if (frames.length === 0) throw new PackError("no-frames", "There is no frame to pack.");
    // A buffer listed more than once is cut once: its blocks share their pixels.
    const cut = new Map<PixelBuffer, Block>();
    const blocks = frames.map((frame, index): Block => {
        const earlier = cut.get(frame);
        if (earlier)
            return { pixels: earlier.pixels, rect: { ...earlier.rect, frameIndices: [index] } };
        const block = blockOf(frame, index, resolved);
        cut.set(frame, block);
        return block;
    });
    const kept = resolved.mergeDuplicates ? mergeBlocks(blocks) : blocks;

    const { padding, extrude } = resolved;
    const widths = kept.map(({ rect }) => rect.w + 2 * extrude + padding);
    const heights = kept.map(({ rect }) => rect.h + 2 * extrude + padding);
    const order = kept
        .map((_, item) => item)
        .sort((a, b) => heights[b] - heights[a] || widths[b] - widths[a] || a - b);

    let best: (Placement & { width: number; height: number }) | null = null;
    let smallest: { width: number; height: number } | null = null;
    for (const binWidth of candidateWidths(widths, heights, padding)) {
        const placement = placeOnSkyline(widths, heights, order, binWidth);
        const width = placement.usedW + padding;
        const height = placement.usedH + padding;
        const larger = (a: { width: number; height: number }) => Math.max(a.width, a.height);
        if (!smallest || Math.max(width, height) < larger(smallest)) smallest = { width, height };
        if (width > MAX_ATLAS_SIDE || height > MAX_ATLAS_SIDE) continue;
        const area = width * height;
        const better =
            !best ||
            area < best.width * best.height ||
            (area === best.width * best.height &&
                (Math.max(width, height) < larger(best) ||
                    (Math.max(width, height) === larger(best) && width < best.width)));
        if (better) best = { ...placement, width, height };
    }
    if (!best) {
        const required = smallest ?? { width: 0, height: 0 };
        throw new PackError(
            "atlas-size",
            `The atlas needs ${required.width}x${required.height} px; the limit is ` +
                `${MAX_ATLAS_SIDE} px per side.`,
            { required },
        );
    }

    const { width, height } = best;
    const { maxBytes } = limits;
    if (maxBytes !== undefined && width * height * 4 > maxBytes) {
        throw new PackError(
            "memory",
            `The atlas would take ${width}x${height} px, ${width * height * 4} bytes; ` +
                `the limit is ${maxBytes} bytes.`,
            { required: { width, height } },
        );
    }
    const atlas = allocateAtlas(width, height);
    const placed = best;
    const rects = kept.map(({ pixels, rect }, item): PackedRect => {
        const left = padding + placed.xs[item];
        const top = padding + placed.ys[item];
        blitPixels(atlas, pixels, left, top);
        return { ...rect, x: left + extrude, y: top + extrude };
    });
    return { atlas, rects };
}
