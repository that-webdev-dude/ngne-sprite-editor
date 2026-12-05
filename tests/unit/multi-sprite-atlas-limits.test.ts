import { describe, expect, it } from "vitest";
import {
    combinedAtlas,
    combinedBundle,
    defaultCombinedSettings,
    planCombined,
} from "../../src/core/combinedExport";
import { ExportError, MAX_ATLAS_ENTRIES, MAX_ATLAS_FRAMES, PackError } from "../../src/core/export";
import type { SpriteDoc } from "../../src/core/model";
import { createPixelBuffer } from "../../src/core/pixels";
import type { PixelBuffer } from "../../src/core/pixels";
import { coin, hero } from "./multi-sprite-atlas-support";
import { errorOf, sprite } from "./se-051-support";

// The limits of SPEC §9.2 and §9.4 hold for all the sprites of a combined export together,
// and each is a typed error naming the limit, raised before anything is written.

/** A 1×1 sprite of `count` empty frames: nothing to composite until it is exported. */
function frames(name: string, count: number): SpriteDoc {
    return sprite({ name, frames: new Array<PixelBuffer | null>(count).fill(null), size: [1, 1] });
}

describe("multi-sprite atlas, limits", () => {
    it("refuses more than 65 536 frames in all, naming the limit, before compositing", () => {
        const docs = [frames("a", 40_000), frames("b", 25_537)];
        const error = errorOf(ExportError, () => planCombined(docs, "atlas"));

        expect([error.code, error.count, error.limit]).toEqual([
            "too-many-frames",
            MAX_ATLAS_FRAMES + 1,
            MAX_ATLAS_FRAMES,
        ]);
        expect(error.message).toBe(
            "The sprites have 65537 frames together; an atlas holds at most 65536.",
        );
        // The bundle refuses the same way, before a frame is composited.
        const bundled = errorOf(ExportError, () => combinedBundle(docs, defaultCombinedSettings()));
        expect(bundled.code).toBe("too-many-frames");
        // At the limit the plan is made.
        expect(() =>
            planCombined([frames("a", 40_000), frames("b", 25_536)], "atlas"),
        ).not.toThrow();
    });

    it("refuses more than 65 536 animation entries in all, naming the limit", () => {
        // 255 passes of 200 frames is 51 000 entries a sprite: two exceed the limit together.
        const repeated = (name: string) =>
            sprite({
                name,
                frames: new Array<PixelBuffer | null>(200).fill(null),
                size: [1, 1],
                tags: [{ name: "spin", from: 0, to: 199, repeat: 255 }],
            });
        const error = errorOf(ExportError, () =>
            planCombined([repeated("a"), repeated("b")], "atlas"),
        );

        expect([error.code, error.count, error.limit]).toEqual([
            "too-many-entries",
            102_000,
            MAX_ATLAS_ENTRIES,
        ]);
        expect(error.message).toContain("an atlas holds at most 65536");
    });

    it("names the sprite whose own document cannot be exported", () => {
        const empty = frames("Empty", 0);
        const error = errorOf(ExportError, () => planCombined([hero(), empty], "atlas"));

        expect(error.code).toBe("document");
        expect(error.message).toBe("Sprite “Empty”: The document has no frame to export.");
        expect(errorOf(ExportError, () => planCombined([], "atlas")).code).toBe("settings");
    });

    it("refuses an atlas over 8192 px a side with the PackError naming the limit", () => {
        // 50 frames of 1024×1024: 7 fit in a row of 8192 px, and 8 rows do not.
        const big = frames("big", 50);
        const plan = planCombined([big], "atlas");
        const composite = createPixelBuffer(1024, 1024, 0x336699ff);
        const error = errorOf(PackError, () =>
            combinedAtlas([new Array<PixelBuffer>(50).fill(composite)], plan, {
                ...defaultCombinedSettings(),
                mergeDuplicates: false,
            }),
        );

        expect(error.code).toBe("atlas-size");
        expect(error.message).toContain("the limit is 8192 px per side");
    });

    it("refuses composites that do not match the plan", () => {
        const plan = planCombined([coin()], "atlas");
        const error = errorOf(ExportError, () =>
            combinedAtlas([[createPixelBuffer(8, 8)]], plan, defaultCombinedSettings()),
        );
        expect(error.code).toBe("frames");
    });

    it("refuses an Aseprite JSON form outside its three values", () => {
        const options = defaultCombinedSettings();
        const files = { ...options.files, asepriteJson: "xml" as "none" };
        const error = errorOf(ExportError, () => combinedBundle([coin()], { ...options, files }));
        expect(error.code).toBe("settings");
    });
});
