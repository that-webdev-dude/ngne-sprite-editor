import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
// Modules the page imports from the dev server, for the types of what they export.
import type * as CoreFrames from "../../src/core/frames";
import { BLEND_TOLERANCE } from "./blend-tolerance";
import { openEditor, openSession } from "./se-007-support";
import { installToolkit } from "./se-011-toolkit";
import type { Capture, Crop, FrameTimes, Rect, Rgb, ToolkitOptions } from "./se-011-toolkit";

export type { Alive, CanvasEntry, Capture, Crop, FrameTimes, Rect, Rgb } from "./se-011-toolkit";

// Shared helpers of the SE-011 specs: opening the app or the harness page with the page-side
// toolkit (se-011-toolkit.ts), test documents painted through the real history, and the
// image a document must produce.

export type Rgba = readonly [number, number, number, number];

/** Opens the app with the toolkit installed and waits for the shell and the test hook. */
export async function openViewportEditor(page: Page, options: ToolkitOptions = {}): Promise<void> {
    await page.addInitScript(installToolkit, options);
    await openEditor(page);
}

/**
 * Opens the harness page — an `NgneViewport` without the app — with the toolkit installed.
 * With `manual` the page creates no viewport by itself: the spec calls `se011.create()`.
 */
export async function openHarness(
    page: Page,
    options: ToolkitOptions & { manual?: boolean } = {},
): Promise<void> {
    await page.addInitScript(installToolkit, { track: options.track });
    await page.goto(`/tests/e2e/harness/se-011-viewport.html${options.manual ? "?manual" : ""}`);
    await page.waitForFunction(() => window.se011 !== undefined);
}

/** Waits until the harness page's viewport is at rest. */
export async function harnessSettled(page: Page): Promise<void> {
    await page.waitForFunction(() => window.se011?.probe?.settled === true, undefined, {
        polling: 50,
    });
}

/** The element the viewport fills with its canvas. */
export const viewportHost = (page: Page) => page.locator("[data-viewport-canvas]");

/**
 * Waits until the viewport is at rest: a renderer whose canvas has the host's size in device
 * pixels, and no upload, draw or renderer replacement under way.
 */
export async function settle(page: Page): Promise<void> {
    await page.waitForFunction(
        () => {
            const probe = window.__ngneTest?.viewport;
            const host = document.querySelector("[data-viewport-canvas]");
            const size = probe?.canvasSize;
            if (!probe || !host || !size || !probe.settled) return false;
            const box = host.getBoundingClientRect();
            return (
                Math.abs(size.width - box.width * devicePixelRatio) < 1 &&
                Math.abs(size.height - box.height * devicePixelRatio) < 1
            );
        },
        undefined,
        { polling: 50 },
    );
}

/**
 * The viewport element's size in device pixels, as a `ResizeObserver` reports it for the
 * `device-pixel-content-box`: the size the canvas backing must have (SPEC §6.4). Not the CSS
 * size times the ratio, which is a fraction when a track of the shell has an odd CSS size.
 */
export function hostDeviceSize(page: Page): Promise<{ width: number; height: number }> {
    return viewportHost(page).evaluate(readDeviceSize, false);
}

/**
 * Waits, after a window resize, until the shell has stopped laying out and the viewport is at
 * rest at the size it ended at. The shell lays out twice: a frame after the resize the rail
 * picks its column count for its new height, which changes the viewport element's width, and
 * `settle` alone can match the first layout. So the element's device size must read the same
 * in two consecutive animation frames, then `settle` must hold, and the size must still be the
 * same once it does.
 */
export async function settleResize(page: Page): Promise<void> {
    for (let attempt = 0; attempt < 10; attempt++) {
        const stable = await viewportHost(page).evaluate(readDeviceSize, true);
        await settle(page);
        const after = await hostDeviceSize(page);
        if (after.width === stable.width && after.height === stable.height) return;
    }
    throw new Error("se-011: the viewport element kept changing size after the resize");
}

/**
 * Page side of `hostDeviceSize` and `settleResize`: the element's device size, read by a
 * resize observer in the rendering steps of the next frame. With `untilStable`, read again in
 * each following animation frame until two consecutive frames read the same size.
 */
async function readDeviceSize(
    host: Element,
    untilStable: boolean,
): Promise<{ width: number; height: number }> {
    const read = () =>
        new Promise<{ width: number; height: number }>((resolve) => {
            const observer = new ResizeObserver(([entry]) => {
                const box = entry?.devicePixelContentBoxSize[0];
                observer.disconnect();
                resolve({ width: box?.inlineSize ?? -1, height: box?.blockSize ?? -1 });
            });
            observer.observe(host, { box: "device-pixel-content-box" });
        });
    let size = await read();
    if (!untilStable) return size;
    for (let frame = 0; frame < 60; frame++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const next = await read();
        if (next.width === size.width && next.height === size.height) return size;
        size = next;
    }
    throw new Error("se-011: the viewport element's size did not stop changing");
}

export interface TestDocument {
    id: string;
    width: number;
    height: number;
    /** The id of the frame the document was opened with. */
    frameId: string;
    layerId: string;
}

/** Opens a document as the active session and sets its view. */
export async function openDocument(
    page: Page,
    options: { name?: string; width: number; height: number },
    view?: { scale: number; originX: number; originY: number },
): Promise<TestDocument> {
    const { width, height } = options;
    const id = await openSession(page, { name: options.name ?? "viewport", width, height });
    if (view) await setView(page, id, view);
    const ids = await page.evaluate((id) => {
        const { documents } = window.__ngneTest!.sessions.getState();
        const { session } = documents.find((entry) => entry.id === id)!;
        return { frameId: session.activeFrameId, layerId: session.activeLayerId };
    }, id);
    return { id, width, height, ...ids };
}

export function setView(
    page: Page,
    id: string,
    view: { scale: number; originX: number; originY: number },
): Promise<void> {
    return page.evaluate(
        ({ id, view }) => window.__ngneTest!.sessions.getState().setView(id, view),
        { id, view },
    );
}

/**
 * Writes a whole image into the cel of the active layer at a frame, through a transaction of
 * the document's history (one undo step). `pixels` are RGBA bytes, row by row.
 */
export function paint(
    page: Page,
    id: string,
    pixels: readonly number[],
    frameId?: string,
): Promise<void> {
    return page.evaluate(
        ({ id, pixels, frameId }) => {
            const { documents } = window.__ngneTest!.sessions.getState();
            const { session, history } = documents.find((entry) => entry.id === id)!;
            const transaction = history.begin({
                layerId: session.activeLayerId,
                frameId: frameId ?? session.activeFrameId,
            });
            transaction.image.data.set(pixels);
            const { width, height } = transaction.image;
            transaction.markDirty({ x: 0, y: 0, width, height });
            transaction.commit("Paint");
        },
        { id, pixels: [...pixels], frameId },
    );
}

/** Adds an empty frame after the active one through the history; returns its id. */
export function addFrame(page: Page, id: string): Promise<string> {
    return page.evaluate(async (id) => {
        const path = "/src/core/frames/index.ts";
        const frames = (await import(/* @vite-ignore */ path)) as typeof CoreFrames;
        const { documents } = window.__ngneTest!.sessions.getState();
        const { session, history } = documents.find((entry) => entry.id === id)!;
        history.execute(frames.addFrameCommand(session.doc, session.activeFrameId));
        return session.activeFrameId;
    }, id);
}

/** Makes a frame the active one, as the timeline will: session state, outside the history. */
export function showFrame(page: Page, id: string, frameId: string): Promise<void> {
    return page.evaluate(
        ({ id, frameId }) => {
            const sessions = window.__ngneTest!.sessions.getState();
            const { session } = sessions.documents.find((entry) => entry.id === id)!;
            session.activeFrameId = frameId;
            sessions.touch(id);
        },
        { id, frameId },
    );
}

/** A `width` × `height` image of one colour, as RGBA bytes. */
export function solid(width: number, height: number, colour: Rgba): number[] {
    return Array.from({ length: width * height }, () => [...colour]).flat();
}

/**
 * An opaque test image: every texel differs from its neighbours, and images of different
 * seeds differ in every texel.
 */
export function pattern(width: number, height: number, seed: number): number[] {
    const pixels: number[] = [];
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            pixels.push((x * 37 + seed * 61 + 11) & 255, (y * 53 + seed * 17 + 7) & 255);
            pixels.push((seed * 23 + (x + y) * 2) & 255, 255);
        }
    }
    return pixels;
}

/** The frames the recorder has captured since `record`. */
export function captures(page: Page): Promise<Capture[]> {
    return page.evaluate(() => window.__se011.captures);
}

/**
 * How many animation frames after the one of the action the frame at `stamp` came: 1 is the
 * next animation frame.
 */
export function framesUntil(times: FrameTimes, stamp: number): number {
    return times.stamps.filter((value) => value <= stamp + 0.01).length;
}

/** Which of `images` a crop of the document rectangle shows in full; -1 when none. */
export function shows(
    crop: Crop,
    images: readonly (readonly number[])[],
    width: number,
    scale: number,
    checker: Checker = DARK_CHECKER,
): number {
    return images.findIndex((pixels) => compare(crop, pixels, width, scale, checker).length === 0);
}

/** The colours the dark theme gives the viewport (DESIGN §3.1): the default of the tests. */
export const DARK = {
    workspace: [0x0f, 0x0f, 0x10] as Rgb,
    checkerA: [0x3a, 0x3a, 0x3a] as Rgb,
    checkerB: [0x4a, 0x4a, 0x4a] as Rgb,
    checkerSize: 8,
};

export interface Checker {
    a: Rgb;
    b: Rgb;
    size: number;
}

export const DARK_CHECKER: Checker = { a: DARK.checkerA, b: DARK.checkerB, size: DARK.checkerSize };

/** The document rectangle of SPEC §6.4 in device pixels. */
export function documentRect(
    document: { width: number; height: number },
    view: { scale: number; originX: number; originY: number },
): Rect {
    return {
        x: view.originX,
        y: view.originY,
        width: document.width * view.scale,
        height: document.height * view.scale,
    };
}

/** What `probe.readCanvas()` shows inside `rect`, and how much outside it is not workspace. */
export async function readback(
    page: Page,
    rect: Rect,
    workspace: Rgb = DARK.workspace,
): Promise<{ size: { width: number; height: number }; crop: Crop; outside: number }> {
    return page.evaluate(
        ({ rect, workspace }) => {
            const image = window.__ngneTest!.viewport!.readCanvas();
            if (!image) throw new Error("se-011: the viewport has no ready renderer");
            return {
                size: { width: image.width, height: image.height },
                crop: window.__se011.crop(image, rect),
                outside: window.__se011.outside(image, rect, workspace),
            };
        },
        { rect, workspace },
    );
}

export interface Mismatch {
    /** Device pixel, relative to the canvas. */
    x: number;
    y: number;
    /** Document pixel it belongs to. */
    texel: [number, number];
    expected: number[];
    actual: number[];
    tolerance: number;
}

/** The checkerboard colour behind a document pixel. */
export function checkerAt(checker: Checker, x: number, y: number): Rgb {
    const first = (Math.floor(x / checker.size) + Math.floor(y / checker.size)) % 2 === 0;
    return first ? checker.a : checker.b;
}

/**
 * Compares a crop of the document rectangle with the image the document must produce at an
 * integer `scale`: every texel covers exactly `scale` × `scale` device pixels. An opaque
 * texel has its exact colour, a transparent one the exact checkerboard colour, and a
 * semi-transparent one the blend over the checkerboard within `BLEND_TOLERANCE` per channel
 * (SE-011). Returns the device pixels that differ.
 */
export function compare(
    crop: Crop,
    pixels: readonly number[],
    width: number,
    scale: number,
    checker: Checker = DARK_CHECKER,
): Mismatch[] {
    const mismatches: Mismatch[] = [];
    for (let y = 0; y < crop.height; y++) {
        for (let x = 0; x < crop.width; x++) {
            const tx = Math.floor(x / scale);
            const ty = Math.floor(y / scale);
            const at = (ty * width + tx) * 4;
            const alpha = pixels[at + 3] ?? 0;
            const under = checkerAt(checker, tx, ty);
            const expected = [0, 1, 2].map(
                (channel) =>
                    ((pixels[at + channel] ?? 0) * alpha + (under[channel] ?? 0) * (255 - alpha)) /
                    255,
            );
            const tolerance = alpha === 255 || alpha === 0 ? 0 : BLEND_TOLERANCE;
            const from = (y * crop.width + x) * 4;
            const actual = crop.data.slice(from, from + 4);
            const same =
                actual[3] === 255 &&
                expected.every(
                    (value, channel) => Math.abs((actual[channel] ?? -9) - value) <= tolerance,
                );
            if (!same) {
                mismatches.push({
                    x: crop.x + x,
                    y: crop.y + y,
                    texel: [tx, ty],
                    expected,
                    actual,
                    tolerance,
                });
            }
        }
    }
    return mismatches;
}

/** Asserts that the viewport, read back now, shows the document image and nothing else. */
export async function expectImage(
    page: Page,
    document: { width: number; height: number },
    view: { scale: number; originX: number; originY: number },
    pixels: readonly number[],
    checker: Checker = DARK_CHECKER,
    workspace: Rgb = DARK.workspace,
): Promise<void> {
    const result = await readback(page, documentRect(document, view), workspace);
    expect(compare(result.crop, pixels, document.width, view.scale, checker).slice(0, 5)).toEqual(
        [],
    );
    expect(result.outside).toBe(0);
}
