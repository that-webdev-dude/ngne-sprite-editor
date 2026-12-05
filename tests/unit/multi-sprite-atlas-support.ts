import type { SpriteDoc } from "../../src/core/model";
import { grid, noise, sprite } from "./se-051-support";

// Shared by the multi-sprite atlas tests: sprites of different canvas sizes, pivots, frame
// counts and tags, as a game would combine them.

/** 32×32, pivot at the feet, three frames: `walk` (0–1) and `jump` (2). */
export function hero(name = "Hero"): SpriteDoc {
    return sprite({
        name,
        frames: [noise(32, 32, 1), noise(32, 32, 2), noise(32, 32, 3)],
        tags: [
            { name: "Walk", from: 0, to: 1 },
            { name: "Jump", from: 2, to: 2, repeat: 2 },
        ],
        pivot: [0.5, 1],
    });
}

/** 15×9 (odd), pivot top-left, two frames with a `walk` tag of its own, ping-pong. */
export function slime(name = "Slime"): SpriteDoc {
    return sprite({
        name,
        frames: [noise(15, 9, 11), noise(15, 9, 12)],
        tags: [{ name: "walk", from: 0, to: 1, direction: "pingpong", color: 0x22aa44ff }],
        pivot: [0, 0],
    });
}

/** 8×8, four frames without tags: one default animation. The last frame repeats the first. */
export function coin(name = "Coin"): SpriteDoc {
    const first = noise(8, 8, 21);
    return sprite({
        name,
        frames: [first, noise(8, 8, 22), noise(8, 8, 23), first],
        durations: [80, 80, 80, 120],
    });
}

/** 6×5, one frame, mostly transparent: trim cuts it, and it has no animation. */
export function spark(name = "Spark"): SpriteDoc {
    return sprite({
        name,
        frames: [grid("......", "..AB..", "..CD..", "......", "......")],
        size: [6, 5],
    });
}

/** The four sprites, in the order a test combines them. */
export function mixedSprites(): SpriteDoc[] {
    return [hero(), slime(), coin(), spark()];
}
