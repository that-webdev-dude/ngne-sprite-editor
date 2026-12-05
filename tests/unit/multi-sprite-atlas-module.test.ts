import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { combinedBundle, defaultCombinedSettings } from "../../src/core/combinedExport";
import { runtimeText } from "../../src/core/export/spritesModule";
import { mixedSprites } from "./multi-sprite-atlas-support";
import { compile, textOf } from "./se-051-support";

// The generated `<name>.sprites.ts` of a combined export (SPEC §9.5, §9.8): one module, one
// copy of the runtime, typed with the IDs of every sprite; it compiles under the consumer
// settings of SPEC §9.5.

const UNIT_DIRECTORY = fileURLToPath(new URL(".", import.meta.url));

function moduleText(): string {
    const made = combinedBundle(mixedSprites(), {
        ...defaultCombinedSettings(),
        name: "Game Atlas",
    });
    return textOf(made, "sprites.ts");
}

const CONSUMER = `import type { Frame } from "@ngne/core";
import {
    drawGameAtlas,
    drawGameAtlasTopLeft,
    gameAtlasAnimationDone,
    gameAtlasAnimationFrame,
    gameAtlasImage,
} from "./game-atlas.sprites";
import type { GameAtlasAnimationId, GameAtlasFrameId } from "./game-atlas.sprites";

export const assets = [gameAtlasImage];
const frames: GameAtlasFrameId[] = [
    "hero-0", "hero-1", "hero-2", "slime-0", "slime-1",
    "coin-0", "coin-1", "coin-2", "coin-3", "spark-0",
];
const animations: GameAtlasAnimationId[] = ["hero_walk", "hero_jump", "slime_walk", "coin"];

export function render(frame: Frame, ageMs: number): boolean {
    frames.forEach((id, index) => drawGameAtlas(frame, id, index * 40, 0));
    drawGameAtlasTopLeft(frame, "spark-0", 0, 40, { scale: 2 });
    for (const animation of animations) {
        drawGameAtlas(frame, gameAtlasAnimationFrame(animation, ageMs), 0, 80);
    }
    return gameAtlasAnimationDone("hero_jump", ageMs);
}
`;

describe("multi-sprite atlas, generated module", () => {
    it("carries one copy of the runtime for the whole atlas", () => {
        const text = moduleText();
        const runtime = runtimeText();

        expect(text.endsWith(runtime)).toBe(true);
        expect(text.split(runtime)).toHaveLength(2);
        expect(text.match(/^import /gm)).toHaveLength(2);
    });

    it("compiles with every sprite's frame and animation IDs under the consumer settings", () => {
        const sources = {
            "game-atlas.sprites.ts": moduleText(),
            "consumer.ts": CONSUMER,
        };
        expect(compile(UNIT_DIRECTORY, sources)).toEqual([]);
    });

    it("refuses an ID no sprite has", () => {
        const sources = {
            "game-atlas.sprites.ts": moduleText(),
            "consumer.ts": `${CONSUMER}export const wrong: GameAtlasFrameId = "hero-3";\nexport const walk: GameAtlasAnimationId = "walk";\n`,
        };
        const errors = compile(UNIT_DIRECTORY, sources);

        expect(errors).toHaveLength(2);
        expect(errors.join("\n")).toMatch(/"hero-3"/);
        expect(errors.join("\n")).toMatch(/"walk"/);
    });
});
