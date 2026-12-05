import { describe, expect, it } from "vitest";
import {
    combinedBundle,
    combinedSpriteSlugs,
    defaultCombinedSettings,
    planCombined,
    shortenedAnimationIds,
} from "../../src/core/combinedExport";
import { MAX_ATLAS_ID_LENGTH, isAtlasId } from "../../src/core/export";
import { coin, hero, slime, spark } from "./multi-sprite-atlas-support";
import { noise, sprite } from "./se-051-support";

// The IDs of a combined atlas (SPEC §9.8): `<sprite slug>-<index>` frames,
// `<sprite slug>_<tag ID>` animations, `<sprite slug>` for a tagless sprite's animation,
// clash suffixes on sprite slugs, and the shortening of IDs past 80 characters.

const A64 = "a".repeat(64);
const B64 = "b".repeat(64);

describe("multi-sprite atlas, IDs", () => {
    it("names frames <sprite slug>-<index> and animations <sprite slug>_<tag slug>", () => {
        const plan = planCombined([hero(), slime(), coin(), spark()], "Game Atlas");

        expect(plan.name).toBe("game-atlas");
        expect(plan.sprites.map((s) => s.frameIds)).toEqual([
            ["hero-0", "hero-1", "hero-2"],
            ["slime-0", "slime-1"],
            ["coin-0", "coin-1", "coin-2", "coin-3"],
            ["spark-0"],
        ]);
        expect(plan.sprites.map((s) => s.animations.map((a) => a.id))).toEqual([
            ["hero_walk", "hero_jump"],
            // Two sprites with a `walk` tag: the sprite slug keeps them apart.
            ["slime_walk"],
            // A multi-frame sprite without tags: one animation named by its slug.
            ["coin"],
            // One frame and no tag: no animation, as in SPEC §9.3.
            [],
        ]);
    });

    it("gives a later sprite of a taken slug the lowest free -2, -3, …", () => {
        expect(combinedSpriteSlugs(["Hero", "hero", "HERO!"])).toEqual([
            "hero",
            "hero-2",
            "hero-3",
        ]);
        // A sprite named hero-2 keeps its own slug; the second hero takes the next free one.
        expect(combinedSpriteSlugs(["Hero", "hero", "Hero 2"])).toEqual([
            "hero",
            "hero-3",
            "hero-2",
        ]);
        expect(combinedSpriteSlugs(["", "?", "con"])).toEqual(["sprite", "sprite-2", "con-sprite"]);

        const plan = planCombined([hero(), hero("hero")], "atlas");
        expect(plan.sprites.map((s) => [s.baseSlug, s.slug])).toEqual([
            ["hero", "hero"],
            ["hero", "hero-2"],
        ]);
        expect(plan.sprites[1].frameIds).toEqual(["hero-2-0", "hero-2-1", "hero-2-2"]);
        expect(plan.sprites[1].animations.map((a) => a.id)).toEqual(["hero-2_walk", "hero-2_jump"]);
    });

    it("keeps the tag IDs of SPEC §9.3 within a sprite: duplicates -2, an empty slug tag", () => {
        const doc = sprite({
            name: "Bat",
            frames: [noise(4, 4, 1), noise(4, 4, 2)],
            tags: [
                { name: "Fly", from: 0, to: 1 },
                { name: "fly!", from: 0, to: 0 },
                { name: "★", from: 1, to: 1 },
            ],
        });
        const plan = planCombined([doc], "atlas");
        expect(plan.sprites[0].animations.map((a) => a.id)).toEqual([
            "bat_fly",
            "bat_fly-2",
            "bat_tag",
        ]);
    });

    it("shortens 64-character sprite and tag names to unique IDs of at most 80", () => {
        const long = (name: string) =>
            sprite({
                name,
                frames: [noise(4, 4, 1), noise(4, 4, 2)],
                tags: [
                    { name: B64, from: 0, to: 1 },
                    { name: `${B64}x`, from: 0, to: 0 },
                    { name: `${"b".repeat(60)}-cc`, from: 1, to: 1 },
                ],
            });
        const plan = planCombined([long(A64), long(A64)], "atlas");
        const [first, second] = plan.sprites;

        // Sprite slugs are 64 characters, and 66 with a clash suffix; frame IDs fit.
        expect(first.frameIds[1]).toBe(`${A64}-1`);
        expect(second.frameIds[1]).toBe(`${A64}-2-1`);
        // Every tag of 64 characters gives `<64>_<64>` = 129: shortened to
        // `<sprite slug>_` + the start of the tag ID + `-<n>`, 80 characters in all.
        const ids = plan.sprites.flatMap((s) => s.animations.map((a) => a.id));
        expect(ids).toEqual([
            `${A64}_${"b".repeat(13)}-2`,
            `${A64}_${"b".repeat(13)}-3`,
            `${A64}_${"b".repeat(13)}-4`,
            `${A64}-2_${"b".repeat(11)}-2`,
            `${A64}-2_${"b".repeat(11)}-3`,
            `${A64}-2_${"b".repeat(11)}-4`,
        ]);
        expect(first.animations.map((a) => a.fullId)).toEqual([
            `${A64}_${B64}`,
            // `<64>x` has the slug `<64>x` cut to 64: the second tag of that slug.
            `${A64}_${B64}-2`,
            `${A64}_${"b".repeat(60)}-cc`,
        ]);
        for (const id of ids) {
            expect(id.length).toBeLessThanOrEqual(MAX_ATLAS_ID_LENGTH);
            expect(isAtlasId(id), id).toBe(true);
        }
        expect(new Set(ids).size).toBe(ids.length);

        // The whole bundle is valid with those IDs, and the same each time.
        const settings = defaultCombinedSettings();
        const made = combinedBundle([long(A64), long(A64)], settings);
        expect(Object.keys(made.meta.animations)).toEqual(ids);
        expect(
            Object.keys(combinedBundle([long(A64), long(A64)], settings).meta.animations),
        ).toEqual(ids);
    });

    it("never gives a shortened ID that an ID which fits already has", () => {
        const fits = `${"p".repeat(10)}_${"q".repeat(66)}-2`; // 79 characters
        const ids = shortenedAnimationIds([
            { prefix: `${"p".repeat(10)}_`, rest: `${"q".repeat(80)}` },
            { prefix: `${"p".repeat(10)}_`, rest: `${"q".repeat(66)}-2` },
        ]);
        expect(ids[1]).toBe(fits);
        expect(ids[0]).toBe(`${"p".repeat(10)}_${"q".repeat(67)}-2`);
        expect(ids[0]).toHaveLength(80);

        // A cut that ends on "-" drops it.
        const [dashed] = shortenedAnimationIds([
            { prefix: "s_", rest: `${"r".repeat(75)}-tail-${"t".repeat(10)}` },
        ]);
        expect(dashed).toBe(`s_${"r".repeat(75)}-2`);
    });

    it("lists the final IDs in the bundle the dialog shows, before anything is written", () => {
        const made = combinedBundle([hero(), slime(), coin()], defaultCombinedSettings());

        expect(Object.keys(made.meta.frames)).toEqual(made.plan.sprites.flatMap((s) => s.frameIds));
        expect(Object.keys(made.meta.animations)).toEqual(
            made.plan.sprites.flatMap((s) => s.animations.map((a) => a.id)),
        );
    });
});
