import { describe, expect, it } from "vitest";
import { combinedBundle, defaultCombinedSettings } from "../../src/core/combinedExport";
import type { CombinedSettings } from "../../src/core/combinedExport";
import { compositeFrame } from "../../src/core/composite";
import { pack, validateAtlas } from "../../src/core/export";
import { cropPixels } from "../../src/core/pixels";
import { decodePng } from "../../src/core/png";
import { coin, hero, mixedSprites, slime, spark } from "./multi-sprite-atlas-support";
import { textOf } from "./se-051-support";

// The bundle of the combined export (SPEC §9.1, §9.8): one PNG and one `ngne-sprite-atlas`
// v1 of every frame of every sprite, each frame with its own sprite's source size and pivot.

function settings(change: Partial<CombinedSettings> = {}): CombinedSettings {
    return { ...defaultCombinedSettings(), ...change };
}

const ALL_FILES: CombinedSettings["files"] = {
    spritesTs: true,
    previewConfig: true,
    asepriteJson: "array",
};

describe("multi-sprite atlas, bundle", () => {
    it("writes one PNG and one atlas JSON that pass validateAtlas", async () => {
        const made = combinedBundle(mixedSprites(), settings({ name: "Game" }));

        expect(made.files.map((file) => file.name)).toEqual([
            "game.png",
            "game.atlas.json",
            "game.sprites.ts",
            "game.preview.config.mjs",
        ]);
        const png = await decodePng(made.files[0].bytes);
        const json: unknown = JSON.parse(textOf(made, "atlas.json"));
        expect(validateAtlas(json, png)).toEqual(made.meta);
        expect(made.meta.image).toBe("game.png");
        expect(made.meta.format).toBe("ngne-sprite-atlas");
        expect(made.meta.version).toBe(1);
    });

    it("gives each frame its own sprite's source size, offsets and pivot", () => {
        const made = combinedBundle(mixedSprites(), settings({ trim: true }));
        const { frames } = made.meta;

        expect(frames["hero-0"]).toMatchObject({ sourceW: 32, sourceH: 32, pivot: [0.5, 1] });
        expect(frames["slime-1"]).toMatchObject({ sourceW: 15, sourceH: 9, pivot: [0, 0] });
        expect(frames["coin-2"]).toMatchObject({ sourceW: 8, sourceH: 8, pivot: [0.5, 0.5] });
        // Trimmed to its 2×2 pixels at (2, 1).
        expect(frames["spark-0"]).toMatchObject({
            w: 2,
            h: 2,
            sourceW: 6,
            sourceH: 5,
            offsetX: 2,
            offsetY: 1,
        });
    });

    it("draws each frame's composite in its rectangle", () => {
        const sprites = mixedSprites();
        const made = combinedBundle(sprites, settings({ padding: 2, extrude: 1 }));

        for (const doc of sprites) {
            doc.frames.forEach((frame, index) => {
                const id = `${doc.name.toLowerCase()}-${index}`;
                const rect = made.meta.frames[id];
                const alone = pack([compositeFrame(doc, frame.id)], { padding: 0 }).atlas;
                const placed = cropPixels(made.atlas, {
                    x: rect.x,
                    y: rect.y,
                    width: rect.w,
                    height: rect.h,
                });
                expect(placed.data, id).toEqual(alone.data);
            });
        }
    });

    it("holds every frame of every sprite and an animation for every tag and tagless sprite", () => {
        const made = combinedBundle(mixedSprites(), settings());
        const { frames, animations } = made.meta;

        expect(Object.keys(frames)).toHaveLength(3 + 2 + 4 + 1);
        expect(Object.keys(animations)).toEqual(["hero_walk", "hero_jump", "slime_walk", "coin"]);
        // `repeat` 2 is written out pass by pass; ping-pong of two frames is one pass of two.
        expect(animations.hero_jump).toMatchObject({ playback: "once", durationMs: 200 });
        expect(animations.slime_walk.entries.map((entry) => entry.frame)).toEqual([
            "slime-0",
            "slime-1",
        ]);
        expect(animations.coin).toMatchObject({ playback: "loop", durationMs: 360 });
        expect(animations.coin.entries.map((entry) => entry.frame)).toEqual([
            "coin-0",
            "coin-1",
            "coin-2",
            "coin-3",
        ]);
    });

    it("merges identical frames across sprites into one rectangle, each keeping its ID", () => {
        // Two sprites with the same pixels but different pivots.
        const left = coin("Left");
        const right = coin("Right");
        right.pivot = { x: 0, y: 1 };
        const merged = combinedBundle([left, right], settings());
        const { frames } = merged.meta;

        const at = (id: string) => [frames[id].x, frames[id].y];
        expect(at("right-0")).toEqual(at("left-0"));
        expect(at("left-3")).toEqual(at("left-0"));
        expect(frames["right-0"].pivot).toEqual([0, 1]);
        expect(frames["left-0"].pivot).toEqual([0.5, 0.5]);

        const apart = combinedBundle([left, right], settings({ mergeDuplicates: false }));
        expect(apart.atlas.width * apart.atlas.height).toBeGreaterThan(
            merged.atlas.width * merged.atlas.height,
        );
    });

    it("is byte-identical for identical sprites and settings", () => {
        const options = settings({ trim: true, extrude: 2, files: ALL_FILES });
        const first = combinedBundle(mixedSprites(), options);
        const second = combinedBundle(mixedSprites(), options);

        expect(second.files.map((file) => file.name)).toEqual(first.files.map((file) => file.name));
        second.files.forEach((file, index) => {
            expect(file.bytes, file.name).toEqual(first.files[index].bytes);
        });
    });

    it("writes one Aseprite JSON with every frame and a frame tag per animation", () => {
        const made = combinedBundle(
            [hero(), slime(), coin(), spark()],
            settings({ files: ALL_FILES }),
        );
        const sheet = JSON.parse(textOf(made, "aseprite.json")) as {
            frames: { filename: string; duration: number; sourceSize: { w: number } }[];
            meta: { image: string; frameTags: Record<string, unknown>[] };
        };

        expect(sheet.frames.map((frame) => frame.filename)).toEqual(Object.keys(made.meta.frames));
        expect(sheet.frames.map((frame) => frame.duration)).toEqual([
            100, 100, 100, 100, 100, 80, 80, 80, 120, 100,
        ]);
        expect(sheet.frames[3].sourceSize.w).toBe(15);
        expect(sheet.meta.image).toBe("atlas.png");
        expect(sheet.meta.frameTags).toEqual([
            { name: "hero_walk", from: 0, to: 1, direction: "forward", color: "#000000ff" },
            {
                name: "hero_jump",
                from: 2,
                to: 2,
                direction: "forward",
                repeat: "2",
                color: "#000000ff",
            },
            { name: "slime_walk", from: 3, to: 4, direction: "pingpong", color: "#22aa44ff" },
            { name: "coin", from: 5, to: 8, direction: "forward" },
        ]);
    });

    it("writes one preview config naming every frame and animation of the atlas", () => {
        const made = combinedBundle(mixedSprites(), settings({ name: "Pack" }));
        const config = textOf(made, "preview.config.mjs");

        expect(config).toContain('images: [{ id: "pack", src: new URL("./pack.png"');
        for (const id of Object.keys(made.meta.frames)) {
            expect(config).toContain(`{ id: ${JSON.stringify(id)}, image: "pack"`);
        }
        for (const id of Object.keys(made.meta.animations)) {
            expect(config).toContain(`id: ${JSON.stringify(id)},`);
        }
    });

    it("leaves the documents as they were", () => {
        const sprites = mixedSprites();
        const before = sprites.map((doc) =>
            JSON.stringify({ ...doc, cels: [...doc.cels], images: [...doc.images] }),
        );
        combinedBundle(sprites, settings({ trim: true }));

        expect(
            sprites.map((doc) =>
                JSON.stringify({ ...doc, cels: [...doc.cels], images: [...doc.images] }),
            ),
        ).toEqual(before);
    });
});
