import { createViewMapping } from "../../../src/app/view/coordinates";
import { bitmapFromPixels } from "../../../src/engine/bitmaps";
import { imageQuad, tiledCopies } from "../../../src/engine/viewport/geometry";
import type { Quad } from "../../../src/engine/viewport/geometry";
import { referenceDeviceRect } from "../../../src/engine/viewport/referenceSlots";
import type { PixelBuffer } from "../../../src/core/model";
import type { ViewportReference, ViewportView } from "../../../src/engine/viewport/types";
import { adapterName } from "./adapter";
import { draw, unsnapped, withRenderer } from "./renderer";

// gh-15: the viewport's placement (quads scaled into whole device pixels under a camera at
// zoom 1) against two ways to let NGNE's `Camera.zoom` scale, on one bare renderer, the canvas
// read back after each (SPEC §6.7):
//
//   plain   quads at document size; the camera's corner at the rounded origin
//   fitted  the viewport's rounded quads divided by the zoom, so that the camera multiplies
//           them back: whole-device-pixel edges, but no longer document-sized quads
//
// Returns plain numbers for `tests/e2e/camera-zoom.spec.ts`.

const SIDE = 512;
const CLEAR = 0x000000;

export interface ZoomCase {
    width: number;
    height: number;
    scale: number;
}

/** Canvas pixels that differ from the viewport's placement. */
export interface Differing {
    plain: number;
    fitted: number;
}

export interface ZoomResult extends ZoomCase {
    /** Canvas pixels the document covers as the viewport places it. */
    covered: number;
    document: Differing;
    /** Canvas pixels that only one of the plain drawing and the document rectangle covers. */
    edge: number;
    /** The document with its eight tiled-mode copies (SE-062). */
    tiled: Differing;
    /** A reference at a fractional document position, drawn `linear` (SPEC §7.6). */
    reference: Differing;
    /**
     * Device pixels of the document rectangle that show another texel than the pointer mapping
     * (`createViewMapping`) names there. Means something from 1× up only: below, a device
     * pixel covers several texels and NGNE's sampling picks one.
     */
    pointer: { viewport: number; plain: number };
}

/** An opaque image of up to 256 pixels a side in which every texel has its own colour. */
function texels(width: number, height: number): PixelBuffer {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) data.set([x, y, 255, 255], (y * width + x) * 4);
    }
    return { width, height, data };
}

/** Opaque texels that differ strongly from their neighbours: filtering shows any shift. */
function contrasted(width: number, height: number): PixelBuffer {
    const image = texels(width, height);
    for (let at = 0; at < image.data.length; at += 4) {
        const x = image.data[at]!;
        const y = image.data[at + 1]!;
        image.data.set(
            [(x * 97 + y * 31) & 255, (x * 53 + y * 151) & 255, (x ^ y) & 1 ? 255 : 0],
            at,
        );
    }
    return image;
}

function differing(a: ImageData, b: ImageData): number {
    const left = new Uint32Array(a.data.buffer);
    const right = new Uint32Array(b.data.buffer);
    return left.reduce((count, value, at) => (value === right[at] ? count : count + 1), 0);
}

/** Canvas pixels covered (blue is 255 in every texel of `texels`) in one drawing only. */
function edges(a: ImageData, b: ImageData): number {
    let count = 0;
    for (let at = 2; at < a.data.length; at += 4) {
        if (a.data[at] !== b.data[at]) count++;
    }
    return count;
}

/** `quad` in the space of a camera of zoom `scale` whose corner is the canvas's. */
function divided(quad: Quad, scale: number): Quad {
    return {
        ...quad,
        x: quad.x / scale,
        y: quad.y / scale,
        width: quad.width / scale,
        height: quad.height / scale,
    };
}

function zoomed(x: number, y: number, scale: number) {
    const camera = unsnapped();
    camera.cut(x, y, scale);
    return camera;
}

/** Device pixels of the document rectangle that do not show the texel the mapping names. */
function mismatched(read: ImageData, view: ViewportView, width: number, height: number): number {
    const mapping = createViewMapping({
        view,
        docWidth: width,
        docHeight: height,
        ratio: 1,
        left: 0,
        top: 0,
    });
    const { rect } = mapping;
    let wrong = 0;
    for (let y = rect.y; y < Math.min(SIDE, rect.y + rect.height); y++) {
        for (let x = rect.x; x < Math.min(SIDE, rect.x + rect.width); x++) {
            const named = mapping.clientToDoc(x, y);
            const at = (y * SIDE + x) * 4;
            const shown = read.data;
            if (shown[at] !== named.x || shown[at + 1] !== named.y || shown[at + 2] !== 255)
                wrong++;
        }
    }
    return wrong;
}

/** The texture ID of a document of this size. */
const documentTexture = (size: { width: number; height: number }) =>
    `doc:${size.width}x${size.height}`;

function compare(cases: readonly ZoomCase[]) {
    return withRenderer(SIDE, SIDE, async (renderer, canvas, errors) => {
        const results: ZoomResult[] = [];
        const image = contrasted(40, 28);
        await renderer.texture("reference", await bitmapFromPixels(image), undefined, {
            filter: "linear",
        });
        const show = (camera: ReturnType<typeof unsnapped>, quads: readonly Quad[]) =>
            draw(renderer, canvas, camera, quads, CLEAR);

        // One texture per document size, all uploaded before the first drawing.
        const documents = new Map(cases.map((c) => [documentTexture(c), c]));
        await Promise.all(
            [...documents].map(async ([id, { width, height }]) =>
                renderer.texture(id, await bitmapFromPixels(texels(width, height))),
            ),
        );

        for (const { width, height, scale } of cases) {
            const view = { scale, originX: 7, originY: 5 };
            const corner = zoomed(-view.originX / scale, -view.originY / scale, scale);
            const measure = (viewport: readonly Quad[], plain: readonly Quad[]) => {
                const today = show(unsnapped(), viewport);
                const unrounded = show(corner, plain);
                const fitted = show(
                    zoomed(0, 0, scale),
                    viewport.map((quad) => divided(quad, scale)),
                );
                return {
                    today,
                    unrounded,
                    counts: {
                        plain: differing(today, unrounded),
                        fitted: differing(today, fitted),
                    },
                };
            };

            const quad = imageQuad(documentTexture({ width, height }), 0, view, { width, height });
            const own: Quad = { ...quad, x: width / 2, y: height / 2, width, height };
            const single = measure([quad], [own]);
            const tiled = measure(
                [quad, ...tiledCopies(quad, "both")],
                [own, ...tiledCopies(own, "both")],
            );

            const layer: ViewportReference = {
                id: "reference",
                image,
                x: 0.3,
                y: 0.7,
                scale: 1,
                opacity: 255,
                placement: "front",
            };
            const rect = referenceDeviceRect(view, layer);
            const placed: Quad = {
                texture: "reference",
                layer: 0,
                x: rect.x + rect.width / 2,
                y: rect.y + rect.height / 2,
                width: rect.width,
                height: rect.height,
            };
            const free: Quad = {
                ...placed,
                x: layer.x + image.width / 2,
                y: layer.y + image.height / 2,
                width: image.width,
                height: image.height,
            };
            const reference = measure([placed], [free]);

            const black = new ImageData(SIDE, SIDE);
            new Uint32Array(black.data.buffer).fill(0xff000000);
            results.push({
                width,
                height,
                scale,
                covered: differing(single.today, black),
                document: single.counts,
                edge: edges(single.today, single.unrounded),
                tiled: tiled.counts,
                reference: reference.counts,
                pointer: {
                    viewport: mismatched(single.today, view, width, height),
                    plain: mismatched(single.unrounded, view, width, height),
                },
            });
        }
        return { results, errors };
    });
}

(window as unknown as { cameraZoom: unknown }).cameraZoom = { compare };
const adapterOutput = document.querySelector("#adapter");
const adapter = await adapterName();
if (adapterOutput) adapterOutput.textContent = adapter;
