import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PixelBuffer } from "../../src/core/model";
import { UploadQueue } from "../../src/engine/UploadQueue";
import {
    MIN_FILTERED_SHARE,
    referenceDeviceRect,
    ReferenceSlots,
    referenceTextures,
    RESAMPLE_QUIET_MS,
} from "../../src/engine/viewport/referenceSlots";
import type { ReferenceTag } from "../../src/engine/viewport/referenceSlots";
import type { ViewportReference, ViewportView } from "../../src/engine/viewport/types";
import { bitmap, FakeRenderer } from "./se-011-support";

// Issue #14: reference slots drawn with NGNE's linear filtering (SPEC §6.4, §7.6). At half the
// display source's size on screen or more, the display source itself is drawn linear and a zoom
// or a move uploads nothing; below half, the CPU resample to the size on screen stays, drawn
// nearest, once the size has held for 100 ms.

const images = new Map<number, PixelBuffer>();

/** A reference of a square image `side` px wide: the same image object for the same side. */
function ref(side: number, change: Partial<ViewportReference> = {}): ViewportReference {
    let image = images.get(side);
    if (!image) {
        image = { width: side, height: side, data: new Uint8ClampedArray(0) };
        images.set(side, image);
    }
    return { id: "r", image, x: 0, y: 0, scale: 1, opacity: 255, placement: "behind", ...change };
}

function slotsIn(view: ViewportView) {
    const scene = { document: { width: 64, height: 64 }, epoch: 1, view, references: [ref(1)] };
    const renderer = new FakeRenderer();
    const slots = new ReferenceSlots(scene, new UploadQueue<ReferenceTag>({ target: renderer }), {
        // The label tells the size asked for and whether the image is for filtering.
        referenceBitmap: async (_image, width, height, filtered) =>
            bitmap(`${width}x${height}${filtered ? " bled" : ""}`),
        gate: () => undefined,
        onStuck: () => {},
    });
    let resolved = 0;
    /** Sets the view, syncs and resolves the uploads made at once. */
    const show = async (change: Partial<ViewportView>, reference?: ViewportReference) => {
        scene.view = { ...scene.view, ...change };
        if (reference) scene.references = [reference];
        slots.sync();
        for (let turn = 0; turn < 30; turn++) await Promise.resolve();
        while (resolved < renderer.calls.length) renderer.calls[resolved++]?.resolve();
        for (let turn = 0; turn < 30; turn++) await Promise.resolve();
    };
    /** Each upload as `<image> <sampling>`. */
    const uploads = () =>
        renderer.calls.map((call) => `${call.source.label} ${call.sampling?.filter ?? "nearest"}`);
    return { scene, slots, show, uploads };
}

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

describe("reference filtering", () => {
    it("at magnification uploads the display source once, linear, and no resample runs after the zoom settles", async () => {
        const { slots, show, uploads } = slotsIn({ scale: 2, originX: 0, originY: 0 });
        await show({}, ref(32));
        expect(uploads()).toEqual(["32x32 bled linear"]);
        for (const [scale, originX] of [
            [3, 0],
            [4, 7],
            [8, -13],
            [16, 5],
            [32, 0],
            [10, 3],
        ] as const) {
            await show({ scale, originX });
            expect(slots.waiting).toBe(false);
            vi.advanceTimersByTime(RESAMPLE_QUIET_MS * 3);
            await show({});
            // Drawn from the slot over its new rectangle.
            expect(slots.quads()[0]).toMatchObject({ texture: "ed:ref:0", width: 32 * scale });
        }
        expect(uploads()).toEqual(["32x32 bled linear"]);
    });

    it("down to half the display source, a move that changes the rounded size by 1 px uploads nothing", async () => {
        // A 64 px image at scale 0.7: 45 device pixels wide at x 0.3, 44 at x 0.6 (F75).
        const view = { scale: 1, originX: 0, originY: 0 };
        const near = ref(64, { scale: 0.7, x: 0.3 });
        const far = ref(64, { scale: 0.7, x: 0.6 });
        expect(referenceDeviceRect(view, near).width).toBe(45);
        expect(referenceDeviceRect(view, far).width).toBe(44);
        const { slots, show, uploads } = slotsIn(view);
        await show({}, near);
        await show({}, far);
        expect(slots.waiting).toBe(false);
        vi.advanceTimersByTime(RESAMPLE_QUIET_MS);
        // Half the display source, 32 px, is still drawn from it.
        await show({}, ref(64, { scale: 0.5 }));
        vi.advanceTimersByTime(RESAMPLE_QUIET_MS);
        await show({});
        expect(uploads()).toEqual(["64x64 bled linear"]);
    });

    it("below half resamples on the CPU to the size on screen, drawn nearest, once it held 100 ms; back at half the display source is uploaded at once", async () => {
        const { slots, show, uploads } = slotsIn({ scale: 1, originX: 0, originY: 0 });
        // 256 px at scale 0.25: 64 px on screen, a quarter of the display source.
        await show({}, ref(256, { scale: 0.25 }));
        expect(uploads()).toEqual(["64x64 nearest"]);
        await show({ scale: 1.5 });
        expect(slots.waiting).toBe(true);
        vi.advanceTimersByTime(RESAMPLE_QUIET_MS - 1);
        await show({});
        expect(uploads()).toHaveLength(1);
        vi.advanceTimersByTime(1);
        await show({});
        expect(uploads()).toEqual(["64x64 nearest", "96x96 nearest"]);
        // 2×: 128 px, half of 256.
        await show({ scale: 2 });
        expect(slots.waiting).toBe(false);
        expect(uploads()).toEqual(["64x64 nearest", "96x96 nearest", "256x256 bled linear"]);
        expect(slots.shown()[0]).toEqual({ layerId: "r", width: 256, height: 256 });
    });

    it("filters the display source and a texture the 16 MP budget scaled down, not a CPU resample to the size on screen", () => {
        const view = { scale: 1, originX: 0, originY: 0 };
        expect(MIN_FILTERED_SHARE).toBe(0.5);
        expect(referenceTextures(view, [ref(64, { scale: 0.5 })])).toEqual([
            { width: 64, height: 64, filtered: true, whole: true },
        ]);
        expect(referenceTextures(view, [ref(64, { scale: 0.25 })])).toEqual([
            { width: 16, height: 16, filtered: false, whole: false },
        ]);
        // Four 4096 px references at 1:1: 2048 px each, magnified on screen.
        const four = ["a", "b", "c", "d"].map((id) => ({ ...ref(4096), id }));
        expect(referenceTextures(view, four)).toEqual(
            four.map(() => ({ width: 2048, height: 2048, filtered: true, whole: false })),
        );
    });
});
