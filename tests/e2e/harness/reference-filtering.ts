import type { TextureSampling, WebGPURenderer } from "@ngne/core";
import type { PixelBuffer } from "../../../src/core/model";
import { pixelAt } from "../../../src/engine/testing/readCanvas";
import { displaySize, referenceTextures } from "../../../src/engine/viewport/referenceSlots";
import { ReferenceSources } from "../../../src/engine/viewport/referenceSources";
import { adapterName } from "./adapter";
import { draw, unsnapped, withRenderer } from "./renderer";

// Issue #14: reference images drawn by NGNE's linear filtering (`@ngne/core` 0.4.0
// `TextureSampling`) against the CPU resample of SE-045 (SPEC §7.6), on a bare renderer. Each
// case draws one square reference over an opaque clear colour by every path and compares the
// pixels with an exact result computed here in premultiplied alpha: the area (box) average of
// the source under each device pixel when minified, the bilinear interpolation of the source
// when magnified. Read by `tests/e2e/reference-filtering.spec.ts`.

/** What a reference holds: smooth colour, detail up to the source's Nyquist, or translucency. */
export type Content = "gradient" | "zone" | "translucent";

/**
 * How a reference reaches the screen:
 * - `cpu`: the editor before issue #14, a CPU resample to the size on screen drawn nearest, or
 *   the display source drawn nearest when the size on screen is larger;
 * - `linear`: the display source as the editor makes it (premultiplied bitmap), drawn linear;
 * - `bled`: the display source with the colour of each transparent texel taken from its
 *   neighbours (`referenceBleed`), as a straight-alpha bitmap, drawn linear;
 * - `level`: a CPU downscale to the display side halved until the size on screen is more than
 *   half of it, drawn linear (a mip level chosen on the CPU; measured, not adopted);
 * - `editor`: the editor since issue #14 (`referenceTextures`): the display source drawn
 *   linear down to half its size, bled when it has transparent texels; below, the CPU
 *   resample to the size on screen drawn nearest.
 */
export type PathName = "cpu" | "linear" | "bled" | "level" | "editor";

export interface CaseSpec {
    content: Content;
    /** Side of the square source image. */
    source: number;
    /** Side of the square device rectangle it is drawn over. */
    rect: number;
}

export interface PathResult extends Error3 {
    path: PathName;
    /** The middle row's colour channels, left to right. */
    row: number[];
    /** The drawn rectangle as a PNG data URL. */
    png: string;
}

export interface CaseResult {
    spec: CaseSpec;
    /** Device pixels compared. */
    pixels: number;
    /** The exact result's middle row and picture. */
    truth: { row: number[]; png: string };
    paths: PathResult[];
    errors: string[];
}

const CLEAR = 0x808080;
const CLEAR_RGB = [128, 128, 128];
const ORIGIN = 4;

// --- Sources ------------------------------------------------------------------------------

function make(side: number, texel: (x: number, y: number) => number[]): PixelBuffer {
    const data = new Uint8ClampedArray(side * side * 4);
    for (let y = 0; y < side; y++) {
        for (let x = 0; x < side; x++) data.set(texel(x, y), (y * side + x) * 4);
    }
    return { width: side, height: side, data };
}

/** A smooth gradient on each channel, opaque. */
function gradient(side: number): PixelBuffer {
    const last = Math.max(1, side - 1);
    return make(side, (x, y) => [
        Math.round((x * 255) / last),
        Math.round((y * 255) / last),
        Math.round(((x + y) * 255) / (2 * last)),
        255,
    ]);
}

/** A grey zone plate whose frequency rises from the centre to Nyquist at the corners. */
function zone(side: number): PixelBuffer {
    const centre = side / 2;
    const k = 0.5 / Math.hypot(centre, centre);
    return make(side, (x, y) => {
        const r2 = (x + 0.5 - centre) ** 2 + (y + 0.5 - centre) ** 2;
        const v = Math.round(127.5 + 127.5 * Math.cos(Math.PI * k * r2));
        return [v, v, v, 255];
    });
}

/**
 * An opaque yellow disc with an antialiased edge and a translucent blue band, on transparent
 * texels whose colour is black (as a decoded PNG's usually is).
 */
function translucent(side: number): PixelBuffer {
    const centre = side / 2;
    const radius = side * 0.35;
    return make(side, (x, y) => {
        if (y >= Math.floor(side * 0.82) && y < Math.floor(side * 0.92)) return [40, 120, 240, 96];
        let covered = 0;
        for (let sy = 0; sy < 4; sy++) {
            for (let sx = 0; sx < 4; sx++) {
                const dx = x + (sx + 0.5) / 4 - centre;
                const dy = y + (sy + 0.5) / 4 - centre;
                if (dx * dx + dy * dy <= radius * radius) covered++;
            }
        }
        return covered === 0 ? [0, 0, 0, 0] : [240, 200, 40, Math.round((covered * 255) / 16)];
    });
}

const made = new Map<string, PixelBuffer>();
function source(content: Content, side: number): PixelBuffer {
    const key = `${content}:${side}`;
    let image = made.get(key);
    if (!image) {
        image = { gradient, zone, translucent }[content](side);
        // One image kept at a time: the large ones take tens of megabytes each.
        made.clear();
        made.set(key, image);
    }
    return image;
}

// --- The exact result ---------------------------------------------------------------------

type Taps = { index: number; weight: number }[][];

/** Area weights: the share of each source texel under each destination pixel. */
function boxTaps(from: number, to: number): Taps {
    const step = from / to;
    return Array.from({ length: to }, (_, x) => {
        const left = x * step;
        const right = (x + 1) * step;
        const taps: { index: number; weight: number }[] = [];
        for (let t = Math.floor(left); t < Math.ceil(right); t++) {
            const weight = Math.min(right, t + 1) - Math.max(left, t);
            if (weight > 0) taps.push({ index: t, weight: weight / step });
        }
        return taps;
    });
}

/** Bilinear weights at each destination pixel's centre, clamped to the edge. */
function bilinearTaps(from: number, to: number): Taps {
    return Array.from({ length: to }, (_, x) => {
        const u = Math.min(from - 1, Math.max(0, ((x + 0.5) * from) / to - 0.5));
        const i = Math.floor(u);
        const f = u - i;
        return [
            { index: i, weight: 1 - f },
            { index: Math.min(from - 1, i + 1), weight: f },
        ];
    });
}

/**
 * The image resampled with `taps` on both axes in premultiplied alpha and drawn over the clear
 * colour: opaque RGB, three floats per pixel.
 */
function exact(image: PixelBuffer, to: number, taps: Taps): Float64Array {
    const { width: side, data } = image;
    // One source row resampled across, premultiplied: four floats per destination pixel.
    const across = (y: number): Float64Array => {
        const row = new Float64Array(to * 4);
        for (let x = 0; x < to; x++) {
            for (const { index, weight } of taps[x]!) {
                const at = (y * side + index) * 4;
                const a = (data[at + 3]! / 255) * weight;
                for (let c = 0; c < 3; c++) row[x * 4 + c]! += data[at + c]! * a;
                row[x * 4 + 3]! += a;
            }
        }
        return row;
    };
    // Rows are made as the output rows reach them, and kept only while still needed.
    let cache = new Map<number, Float64Array>();
    const out = new Float64Array(to * to * 3);
    for (let y = 0; y < to; y++) {
        const next = new Map<number, Float64Array>();
        const sum = new Float64Array(to * 4);
        for (const { index, weight } of taps[y]!) {
            const row = cache.get(index) ?? across(index);
            next.set(index, row);
            for (let i = 0; i < sum.length; i++) sum[i]! += row[i]! * weight;
        }
        cache = next;
        for (let x = 0; x < to; x++) {
            const a = sum[x * 4 + 3]!;
            for (let c = 0; c < 3; c++) {
                out[(y * to + x) * 3 + c] = sum[x * 4 + c]! + CLEAR_RGB[c]! * (1 - a);
            }
        }
    }
    return out;
}

// --- Paths --------------------------------------------------------------------------------

function png(width: number, height: number, rgb: (x: number, y: number) => number[]): string {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d")!;
    const pixels = context.createImageData(width, height);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            pixels.data.set([...rgb(x, y).map(Math.round), 255], (y * width + x) * 4);
        }
    }
    context.putImageData(pixels, 0, 0);
    return canvas.toDataURL("image/png");
}

/** The texture of `path` for `image` drawn over `rect` device pixels, and its sampling. */
async function upload(
    path: PathName,
    image: PixelBuffer,
    rect: number,
    sources: ReferenceSources,
): Promise<{ bitmap: ImageBitmap; sampling?: TextureSampling }> {
    const display = displaySize(image);
    const linear: TextureSampling = { filter: "linear" };
    switch (path) {
        case "cpu": {
            const size =
                rect > display.width || rect > display.height
                    ? display
                    : { width: rect, height: rect };
            return { bitmap: await sources.bitmap(image, size.width, size.height, false) };
        }
        case "linear":
            return {
                bitmap: await sources.bitmap(image, display.width, display.height, false),
                sampling: linear,
            };
        case "bled":
            return {
                bitmap: await sources.bitmap(image, display.width, display.height, true),
                sampling: linear,
            };
        case "level": {
            let side = display.width;
            while (side / 2 >= rect) side = Math.ceil(side / 2);
            return { bitmap: await sources.bitmap(image, side, side, false), sampling: linear };
        }
        case "editor": {
            const view = { scale: rect / image.width, originX: 0, originY: 0 };
            const reference = {
                id: "r",
                image,
                x: 0,
                y: 0,
                scale: 1,
                opacity: 255,
                placement: "behind" as const,
            };
            const [texture] = referenceTextures(view, [reference]);
            const { width, height, filtered } = texture!;
            const bitmap = await sources.bitmap(image, width, height, filtered);
            return filtered ? { bitmap, sampling: linear } : { bitmap };
        }
    }
}

/** Registers the texture of `path` as `ref:<path>`. */
async function registerPath(
    renderer: WebGPURenderer,
    path: PathName,
    image: PixelBuffer,
    rect: number,
    sources: ReferenceSources,
): Promise<void> {
    const { bitmap, sampling } = await upload(path, image, rect, sources);
    try {
        await renderer.texture(`ref:${path}`, bitmap, undefined, sampling);
    } finally {
        bitmap.close();
    }
}

/** Draws the registered texture of `path` over `rect` device pixels, reads it and releases it. */
function drawPath(
    renderer: WebGPURenderer,
    canvas: HTMLCanvasElement,
    path: PathName,
    rect: number,
): ImageData {
    const id = `ref:${path}`;
    const read = draw(
        renderer,
        canvas,
        unsnapped(),
        [{ texture: id, x: ORIGIN + rect / 2, y: ORIGIN + rect / 2, width: rect, height: rect }],
        CLEAR,
    );
    renderer.releaseTexture(id);
    return read;
}

/** The error of a path's colour channels against the exact result. */
export interface Error3 {
    /** Mean absolute error. */
    mean: number;
    /** Mean signed error: below 0, darker than the exact result. */
    bias: number;
    /** Largest error of any colour channel. */
    worst: number;
    /** Device pixels with any colour channel more than 4 from the exact result. */
    beyond: number;
}

const thousandths = (value: number) => Math.round(value * 1000) / 1000;

/** The pixels of `read` in `area` against `want`, which takes coordinates within the area. */
function compare(
    read: ImageData,
    area: { x: number; y: number; width: number; height: number },
    want: (x: number, y: number) => ArrayLike<number>,
): Error3 {
    let sum = 0;
    let signed = 0;
    let worst = 0;
    let beyond = 0;
    for (let y = 0; y < area.height; y++) {
        for (let x = 0; x < area.width; x++) {
            const shown = pixelAt(read, area.x + x, area.y + y);
            const wanted = want(x, y);
            let off = false;
            for (let c = 0; c < 3; c++) {
                const error = shown[c]! - wanted[c]!;
                sum += Math.abs(error);
                signed += error;
                worst = Math.max(worst, Math.abs(error));
                if (Math.abs(error) > 4) off = true;
            }
            if (off) beyond++;
        }
    }
    const count = area.width * area.height * 3;
    return {
        mean: thousandths(sum / count),
        bias: thousandths(signed / count),
        worst: thousandths(worst),
        beyond,
    };
}

async function run(spec: CaseSpec): Promise<CaseResult> {
    const image = source(spec.content, spec.source);
    const { rect } = spec;
    const magnified = rect > spec.source;
    const truth = exact(
        image,
        rect,
        magnified ? bilinearTaps(spec.source, rect) : boxTaps(spec.source, rect),
    );
    const paths: PathName[] = ["cpu", "linear"];
    if (spec.content === "translucent") paths.push("bled");
    if (!magnified) paths.push("level");
    paths.push("editor");
    const side = rect + 2 * ORIGIN;
    return withRenderer(side, side, async (renderer, canvas, errors) => {
        const sources = new ReferenceSources();
        sources.retain(new Set([image]));
        const results: PathResult[] = [];
        const middle = Math.floor(rect / 2);
        // Each path has its own texture ID: they are made side by side, then drawn one by one.
        await Promise.all(paths.map((path) => registerPath(renderer, path, image, rect, sources)));
        for (const path of paths) {
            const read = drawPath(renderer, canvas, path, rect);
            const area = { x: ORIGIN, y: ORIGIN, width: rect, height: rect };
            const at = (x: number, y: number) => (y * rect + x) * 3;
            const row: number[] = [];
            for (let x = 0; x < rect; x++) {
                row.push(...pixelAt(read, ORIGIN + x, ORIGIN + middle).slice(0, 3));
            }
            results.push({
                path,
                ...compare(read, area, (x, y) => truth.subarray(at(x, y), at(x, y) + 3)),
                row,
                png: png(rect, rect, (x, y) => pixelAt(read, ORIGIN + x, ORIGIN + y).slice(0, 3)),
            });
        }
        sources.retain(new Set());
        const truthRow = Array.from(
            truth.subarray(middle * rect * 3, (middle + 1) * rect * 3),
            (v) => Math.round(v * 10) / 10,
        );
        return {
            spec,
            pixels: rect * rect,
            truth: {
                row: truthRow,
                png: png(rect, rect, (x, y) => [
                    ...truth.subarray((y * rect + x) * 3, (y * rect + x) * 3 + 3),
                ]),
            },
            paths: results,
            errors,
        };
    });
}

/**
 * Yellow and transparent stripes 8 px wide over `width` × 64 px, made into its display source
 * by `ReferenceSources` (over 4096 px: downscaled, read back and bled), uploaded filtered and
 * not, and a strip of 32 × 8 texels of it drawn linear at 8×, against the bilinear
 * interpolation of the display source's premultiplied texels.
 */
async function displayBleed(
    width: number,
): Promise<{ plain: Error3; bled: Error3; errors: string[] }> {
    const image = stripeImage(width);
    const display = displaySize(image);
    const sources = new ReferenceSources();
    sources.retain(new Set([image]));
    const plain = await sources.bitmap(image, display.width, display.height, false);
    const bled = await sources.bitmap(image, display.width, display.height, true);
    sources.retain(new Set());
    // The display source's texels, premultiplied: what the exact result is made of.
    const canvas2d = new OffscreenCanvas(display.width, display.height);
    const context = canvas2d.getContext("2d")!;
    context.drawImage(plain, 0, 0);
    const texels = context.getImageData(0, 0, display.width, display.height).data;
    const premultiplied = (x: number, y: number, c: number) => {
        const cx = Math.min(display.width - 1, Math.max(0, x));
        const cy = Math.min(display.height - 1, Math.max(0, y));
        const at = (cy * display.width + cx) * 4;
        const a = texels[at + 3]! / 255;
        return c === 3 ? a : texels[at + c]! * a;
    };
    const zoom = 8;
    const strip = { x: Math.floor(display.width / 2), y: 24, width: 32, height: 8 };
    const out = { width: strip.width * zoom, height: strip.height * zoom };
    const exactAt = (px: number, py: number): number[] => {
        const u = strip.x + (px + 0.5) / zoom - 0.5;
        const v = strip.y + (py + 0.5) / zoom - 0.5;
        const i = Math.floor(u);
        const j = Math.floor(v);
        const fu = u - i;
        const fv = v - j;
        const value = (c: number) =>
            premultiplied(i, j, c) * (1 - fu) * (1 - fv) +
            premultiplied(i + 1, j, c) * fu * (1 - fv) +
            premultiplied(i, j + 1, c) * (1 - fu) * fv +
            premultiplied(i + 1, j + 1, c) * fu * fv;
        const a = value(3);
        return [0, 1, 2].map((c) => value(c) + CLEAR_RGB[c]! * (1 - a));
    };
    return withRenderer(out.width, out.height, async (renderer, canvas, errors) => {
        const measured: Error3[] = [];
        const bitmaps = [
            ["plain", plain],
            ["bled", bled],
        ] as const;
        await Promise.all(
            bitmaps.map(([id, bitmap]) =>
                renderer
                    .texture(id, bitmap, undefined, { filter: "linear" })
                    .finally(() => bitmap.close()),
            ),
        );
        for (const [id] of bitmaps) {
            const read = draw(
                renderer,
                canvas,
                unsnapped(),
                [
                    {
                        texture: id,
                        x: out.width / 2,
                        y: out.height / 2,
                        width: out.width,
                        height: out.height,
                        u: strip.x / display.width,
                        v: strip.y / display.height,
                        uw: strip.width / display.width,
                        vh: strip.height / display.height,
                    },
                ],
                CLEAR,
            );
            renderer.releaseTexture(id);
            measured.push(compare(read, { x: 0, y: 0, ...out }, exactAt));
        }
        return { plain: measured[0]!, bled: measured[1]!, errors };
    });
}

/** Yellow and transparent black stripes 8 px wide, `width` × 64 px. */
function stripeImage(width: number): PixelBuffer {
    const height = 64;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (x % 16 < 8) data.set([240, 200, 40, 255], (y * width + x) * 4);
        }
    }
    return { width, height, data };
}

/**
 * The display source `ReferenceSources` makes of stripes `width` × 64 px, its middle row read
 * back premultiplied, against the area average of the source's premultiplied texels: the
 * error of its colour channels, 0–255.
 */
async function displayDownscale(width: number): Promise<Omit<Error3, "beyond">> {
    const image = stripeImage(width);
    const display = displaySize(image);
    const sources = new ReferenceSources();
    sources.retain(new Set([image]));
    const bitmap = await sources.bitmap(image, display.width, display.height, false);
    sources.retain(new Set());
    const canvas = new OffscreenCanvas(display.width, display.height);
    const context = canvas.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const y = Math.floor(display.height / 2);
    const row = context.getImageData(0, y, display.width, 1).data;
    // Every source row is the same: the exact row is the area average across.
    const taps = boxTaps(width, display.width);
    let sum = 0;
    let signed = 0;
    let worst = 0;
    for (let x = 0; x < display.width; x++) {
        for (let c = 0; c < 3; c++) {
            let want = 0;
            for (const { index, weight } of taps[x]!) {
                const at = index * 4;
                want += ((image.data[at + c]! * image.data[at + 3]!) / 255) * weight;
            }
            const error = (row[x * 4 + c]! * row[x * 4 + 3]!) / 255 - want;
            sum += Math.abs(error);
            signed += error;
            worst = Math.max(worst, Math.abs(error));
        }
    }
    const count = display.width * 3;
    return {
        mean: thousandths(sum / count),
        bias: thousandths(signed / count),
        worst: thousandths(worst),
    };
}

// --- Page ---------------------------------------------------------------------------------

(window as unknown as { referenceFiltering: unknown }).referenceFiltering = {
    run,
    displayBleed,
    displayDownscale,
};
const adapterOutput = document.querySelector("#adapter");
const adapter = await adapterName();
if (adapterOutput) adapterOutput.textContent = adapter;
