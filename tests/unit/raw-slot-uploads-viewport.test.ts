import { describe, expect, it } from "vitest";
import type { PixelBuffer } from "../../src/core/model";
import { QUAD_LAYER } from "../../src/engine/viewport/geometry";
import { frameKey } from "../../src/engine/viewport/types";
import type { ViewportDocument } from "../../src/engine/viewport/types";
import {
    CHECKER_SLOT,
    PLAY_SLOT,
    frameSlotId,
    replaceSceneDocument,
    ViewportSlots,
} from "../../src/engine/viewport/viewportSlots";
import { bitmap, FakeRenderer, flush, testScene } from "./se-011-support";

// Issue #9: the viewport's slots on raw uploads (SPEC §6.4). Frames and the playback grid go
// into editable textures; a key on screen whose change the document reports with a region is
// sent as that region (the union of the regions reported since its slot's last upload read
// it), anything else whole; a frame on screen whose document changed size is loaded into
// another slot while the old image stays drawn; a grid of other cells is not drawn from while
// it is written. The checker stays a
// bitmap uploaded with `texture()`.

const plain = (frame: string) => frameKey(frame);

/** A document of frames `a` to `j`, `size` × `size`, whose size the test may change. */
function testDocument(size = 4): ViewportDocument & { width: number; height: number } {
    const frames = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
    const images = new Map<string, PixelBuffer>();
    const doc = {
        width: size,
        height: size,
        pixels(key: string): PixelBuffer | null {
            const [frame] = key.split(":");
            if (!frames.includes(frame!)) return null;
            const name = `${key}@${doc.width}x${doc.height}`;
            let image = images.get(name);
            if (!image) {
                image = {
                    width: doc.width,
                    height: doc.height,
                    data: new Uint8ClampedArray(doc.width * doc.height * 4),
                };
                images.set(name, image);
            }
            return image;
        },
    };
    return doc;
}

function setup() {
    const renderer = new FakeRenderer({ label: (pixels) => `${pixels.width}x${pixels.height}` });
    const scene = testScene();
    const changes: string[] = [];
    const slots = new ViewportSlots(scene, {
        target: renderer,
        bitmap: async (pixels) => bitmap(`checker ${pixels.width}x${pixels.height}`),
        rendererFailed: () => false,
        onChange: () => changes.push("change"),
        onError: (error) => {
            throw error;
        },
        onStuck: () => undefined,
        gate: () => undefined,
    });
    let settled = 0;
    const doc = testDocument();
    replaceSceneDocument(scene, doc);
    slots.documentChanged();
    return {
        scene,
        slots,
        renderer,
        doc,
        changes,
        /** Resolves every upload, also those started by the ones before. */
        async land() {
            for (;;) {
                await flush();
                if (settled >= renderer.calls.length) return;
                while (settled < renderer.calls.length) renderer.calls[settled++]?.resolve();
            }
        },
        show(current: string) {
            scene.current = current;
            slots.sync();
        },
        /** The frame updates since `from`: `slot x,y wxh`. */
        updates(from = 0) {
            return renderer.calls
                .slice(from)
                .filter((call) => call.kind === "update" && call.id !== PLAY_SLOT)
                .map((call) => {
                    const r = call.region!;
                    return `${call.id} ${r.destinationX},${r.destinationY} ${r.width}x${r.height}`;
                });
        },
        frameQuad: () => slots.quads().find((quad) => quad.layer === QUAD_LAYER.frame) ?? null,
    };
}

describe("raw slot uploads in the viewport: regions", () => {
    it("sends the region a stroke reports for the frame on screen, in place", async () => {
        const view = setup();
        view.show(plain("a"));
        await view.land();
        const before = view.renderer.calls.length;
        view.slots.invalidate([plain("a")], { x: 1, y: 2, width: 2, height: 1 });
        await view.land();
        expect(view.updates(before)).toEqual(["ed:f:0 1,2 2x1"]);
        expect(view.renderer.created.filter((call) => call.id === "ed:f:0")).toHaveLength(1);
    });

    it("sends the union of the regions reported before the upload reads the pixels", async () => {
        const view = setup();
        view.show(plain("a"));
        await view.land();
        const before = view.renderer.calls.length;
        view.slots.invalidate([plain("a")], { x: 0, y: 0, width: 1, height: 1 });
        view.slots.invalidate([plain("a")], { x: 2, y: 3, width: 1, height: 1 });
        await view.land();
        expect(view.updates(before)).toEqual(["ed:f:0 0,0 3x4"]);
    });

    it("keeps a region reported while an upload is in flight for the next upload", async () => {
        const view = setup();
        view.show(plain("a"));
        await view.land();
        const before = view.renderer.calls.length;
        view.slots.invalidate([plain("a")], { x: 0, y: 0, width: 1, height: 1 });
        await flush();
        // In flight; another change comes.
        view.slots.invalidate([plain("a")], { x: 3, y: 3, width: 1, height: 1 });
        await view.land();
        expect(view.updates(before)).toEqual(["ed:f:0 0,0 1x1", "ed:f:0 3,3 1x1"]);
    });

    it("sends the whole frame for a change reported without a region (a history step)", async () => {
        const view = setup();
        view.show(plain("a"));
        await view.land();
        const before = view.renderer.calls.length;
        view.slots.invalidate([plain("a")], { x: 0, y: 0, width: 1, height: 1 });
        view.slots.invalidate([plain("a")]);
        await view.land();
        expect(view.updates(before)).toEqual(["ed:f:0 0,0 4x4"]);
    });

    it("sends the whole frame into a slot whose last upload read another key", async () => {
        const view = setup();
        view.show(plain("a"));
        await view.land();
        // Fill every slot so that the next key takes a slot that held another.
        for (const frame of ["b", "c", "d", "e", "f", "g", "h"]) {
            view.show(plain(frame));
            await view.land();
        }
        const before = view.renderer.calls.length;
        view.show(plain("i"));
        view.slots.invalidate([plain("i")], { x: 0, y: 0, width: 1, height: 1 });
        await view.land();
        const sent = view.updates(before);
        expect(sent).toHaveLength(1);
        expect(sent[0]).toMatch(/ 0,0 4x4$/);
    });

    it("sends the whole frame after its slot was released and taken again", async () => {
        const view = setup();
        view.show(plain("a"));
        await view.land();
        view.show(plain("b"));
        await view.land();
        // "a" is not on screen: its slot is released.
        view.slots.invalidate([plain("a")]);
        view.show(plain("a"));
        view.slots.invalidate([plain("a")], { x: 0, y: 0, width: 1, height: 1 });
        const before = view.renderer.calls.length;
        await view.land();
        expect(view.updates(before)).toEqual([expect.stringMatching(/ 0,0 4x4$/)]);
    });

    it("sends a tinted ghost as the region its frame reports", async () => {
        const view = setup();
        view.scene.onion = [{ key: frameKey("a", "before"), alpha: 0.5, placement: "behind" }];
        view.show(plain("b"));
        await view.land();
        const slot = view.slots.frames.reservedFor(frameKey("a", "before"));
        const before = view.renderer.calls.length;
        view.slots.invalidate([plain("a")], { x: 1, y: 1, width: 1, height: 1 });
        await view.land();
        expect(view.updates(before)).toEqual([`${frameSlotId(slot)} 1,1 1x1`]);
    });
});

describe("raw slot uploads in the viewport: textures made again", () => {
    it("keeps the old image drawn in full while the frame loads into another slot at the document's new size", async () => {
        const view = setup();
        view.show(plain("a"));
        await view.land();
        expect(view.frameQuad()).toMatchObject({ texture: "ed:f:0", width: 8, height: 8 });

        view.doc.width = 6;
        view.doc.height = 2;
        view.slots.invalidate("all");
        await flush();
        // The old slot keeps its texture and is drawn over its own rectangle meanwhile.
        expect(view.renderer.released).not.toContain("ed:f:0");
        expect(view.frameQuad()).toMatchObject({ texture: "ed:f:0", width: 8, height: 8 });
        const moved = view.slots.frames.reservedFor(plain("a"));
        expect(moved).not.toBe(0);
        expect(view.renderer.created.at(-1)).toMatchObject({
            id: frameSlotId(moved),
            width: 6,
            height: 2,
        });

        await view.land();
        // The new image in full, and the slot left is released.
        expect(view.frameQuad()).toMatchObject({
            texture: frameSlotId(moved),
            width: 12,
            height: 4,
        });
        expect(view.renderer.released).toContain("ed:f:0");
        expect(view.slots.shownKeys().filter((key) => key === plain("a"))).toHaveLength(1);
    });

    it("keeps the checker a bitmap uploaded with texture()", async () => {
        const view = setup();
        view.show(plain("a"));
        await view.land();
        const checker = view.renderer.calls.filter((call) => call.id === CHECKER_SLOT);
        expect(checker.map((call) => call.kind)).toEqual(["texture"]);
        expect(view.renderer.created.map((call) => call.id)).not.toContain(CHECKER_SLOT);
    });
});

describe("raw slot uploads in the viewport: the playback grid", () => {
    it("draws from no grid while a grid of other frames is written in place", async () => {
        const view = setup();
        view.scene.playing = [plain("a"), plain("b")];
        view.show(plain("a"));
        await view.land();
        expect(view.slots.playGrid()?.keys.sort()).toEqual([plain("a"), plain("b")]);
        const grids = () => view.renderer.calls.filter((call) => call.id === PLAY_SLOT);
        expect(grids()).toHaveLength(1);

        // Another range of the same length: the same layout, other frames in its cells.
        view.scene.playing = [plain("c"), plain("d")];
        view.slots.sync();
        await flush();
        expect(grids()).toHaveLength(2);
        expect(view.renderer.created.filter((call) => call.id === PLAY_SLOT)).toHaveLength(1);
        expect(view.slots.playGrid()).toBeNull();
        await view.land();
        expect(view.slots.playGrid()?.keys.sort()).toEqual([plain("c"), plain("d")]);
    });

    it("keeps drawing from the grid while the same frames are written again in place", async () => {
        const view = setup();
        view.scene.playing = [plain("a"), plain("b")];
        view.show(plain("a"));
        await view.land();
        view.slots.invalidate([plain("b")]);
        await flush();
        // "a" is still current in the grid; "b" waits for the new grid.
        expect(view.slots.playGrid()?.keys).toEqual([plain("a")]);
        await view.land();
        expect(view.slots.playGrid()?.keys.sort()).toEqual([plain("a"), plain("b")]);
    });
});
