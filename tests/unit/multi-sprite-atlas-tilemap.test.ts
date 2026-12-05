import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { pack } from "../../src/core/export";
import type { PackOptions } from "../../src/core/export";
import type { PixelBuffer } from "../../src/core/pixels";
import { noise } from "./se-050-support";

// The tilemap editor packs every tileset with a verbatim copy of `pack` (its SPEC §10.2):
// frames of one size, `layout: "grid"`, `padding: 0`, `extrude: 1`, no trim, merging. The
// combined export adds a layout of its own beside `pack` and leaves `pack` as it was; these
// hashes were taken from `pack` before the combined export was added, so any change to its
// output for those options fails here.

const TILESET_OPTIONS: PackOptions = {
    layout: "grid",
    padding: 0,
    extrude: 1,
    trim: false,
    mergeDuplicates: true,
};

/** A transparent tile with one opaque pixel, so trim would change it. */
function speck(size: number, at: number): PixelBuffer {
    const data = new Uint8ClampedArray(size * size * 4);
    data.set([200, 40, 90, 255], at * 4);
    return { width: size, height: size, data };
}

/**
 * `count` tiles of `size` px: noise, with every fifth tile a repeat of an earlier one (merged),
 * every seventh fully transparent and every eleventh a single opaque pixel.
 */
function tileset(size: number, count: number): PixelBuffer[] {
    return Array.from({ length: count }, (_, index) => {
        if (index % 7 === 6)
            return { width: size, height: size, data: new Uint8ClampedArray(size * size * 4) };
        if (index % 11 === 10) return speck(size, index % (size * size));
        return noise(size, size, index % 5 === 4 ? index - 3 : index);
    });
}

/** SHA-256 of the atlas size and bytes, and of the rectangles as JSON. */
function digest(frames: PixelBuffer[]): { atlas: string; rects: string } {
    const { atlas, rects } = pack(frames, TILESET_OPTIONS);
    const image = createHash("sha256");
    image.update(`${atlas.width}x${atlas.height}`);
    image.update(atlas.data);
    return {
        atlas: `${atlas.width}x${atlas.height} ${image.digest("hex")}`,
        rects: createHash("sha256").update(JSON.stringify(rects)).digest("hex"),
    };
}

const CASES: [size: number, count: number, atlas: string, rects: string][] = [
    [
        16,
        1,
        "18x18 5b163e8ed7903b694576451f1fd51e4f503dbd35bc164c7f9bb5381203a18bff",
        "b0cf250525624c1886540b00d4aa7e5da5dd01045a5075007c97fa960124d80e",
    ],
    [
        16,
        7,
        "54x36 4186c30f884b830fe8c6f710076d0f06813b9ce108e1fd10eff158284663dd83",
        "c19fb5c0adde193920d9005a47bc6d7f438922aa2220197e64d1acab4b9d838e",
    ],
    [
        16,
        64,
        "126x126 e3c77221d01739cf42cb90fb74f473ba67de2101d9c3e481a9b9b7014f3ab83a",
        "c470c17cc71e5bf91d312c0ec453bbf065d64b48683e2494acfc097db1ea63b3",
    ],
    [
        8,
        30,
        "50x50 77d00f2ad369c83bf1b1be96a115ee5e04daead627e853f3bbd09ff92dd64719",
        "807bcef79fe98fde8e3a267ee8969e462b4c90e8d6a9b0634416346a76cd9ab6",
    ],
    [
        32,
        23,
        "170x136 671084277070c26adaedd3229f1b86ca1be3ad69606c5627c5a7a6aa75dc0954",
        "53b140573e0f55dc8cdb2b9d38db2cc97fcc85ba8736ee01bd910293deb48740",
    ],
    [
        33,
        12,
        "144x108 d7059d1db33bd2db7db781cec9305e20af97f4e94bfe8a3890e0016c33c80487",
        "0ab4226b71a82d82a92bcf2d955787ba2ae7d41c967c4bb44d60f7d77820f8d4",
    ],
];

describe("multi-sprite atlas: the tilemap editor's tileset packing is unchanged", () => {
    it.each(CASES)("packs %i px tiles ×%i as before", (size, count, atlas, rects) => {
        expect(digest(tileset(size, count))).toEqual({ atlas, rects });
    });
});
