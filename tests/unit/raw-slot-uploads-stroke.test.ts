import { describe, expect, it } from "vitest";
import { frameKey } from "../../src/app/viewport/viewportLink";
import { createDocument, sequentialIds } from "../../src/core/model";
import type { DocSession } from "../../src/core/model";
import { at, harness } from "./se-014-support";

// Issue #9: a live stroke tells the viewport where the frame changed. Each time it shows the
// stroke (at most once per animation frame) it gives the rectangle composited since it last
// did, so the viewport sends that region of the frame on screen instead of the whole frame.

function blank(): DocSession {
    return createDocument({ name: "blank", width: 8, height: 6 }, sequentialIds("blank-"));
}

describe("raw slot uploads: stroke regions", () => {
    it("gives the viewport the rectangle composited since it was told last", () => {
        const h = harness();
        h.open(blank());
        h.pipeline.down(at(h, { x: 2, y: 1 }, { button: 0 }));
        // The first change is shown at once: the pixel of the press.
        expect(h.invalidated).toEqual([[frameKey(h.document().session.activeFrameId)]]);
        expect(h.regions).toEqual([{ x: 2, y: 1, width: 1, height: 1 }]);

        // Two samples in the same animation frame: one region that holds both.
        h.pipeline.move([at(h, { x: 3, y: 1 })]);
        h.pipeline.move([at(h, { x: 5, y: 3 })]);
        h.frames.run();
        expect(h.regions).toHaveLength(2);
        expect(h.regions[1]).toEqual({ x: 3, y: 1, width: 3, height: 3 });

        // The next frame's region starts afresh.
        h.pipeline.move([at(h, { x: 0, y: 5 })]);
        h.frames.run();
        expect(h.regions[2]).toEqual({ x: 0, y: 5, width: 1, height: 1 });
        h.pipeline.up(at(h, { x: 0, y: 5 }, { button: 0, buttons: 0 }));
    });
});
