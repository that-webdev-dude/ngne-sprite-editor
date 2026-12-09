import { describe, expect, it } from "vitest";
import { UploadQueue } from "../../src/engine/UploadQueue";
import type { PixelRect, RawPixels, Upload } from "../../src/engine/UploadQueue";
import { FakeRenderer, flush } from "./se-011-support";

// Issue #9: raw RGBA8 uploads through the upload queue (SPEC §6.4). A slot's pixels go into
// an editable texture made once per size and sampling (`createTexture`) and written in place
// (`updateTexture`), whole or as the region the request names; the texture is made again,
// after its release, at another size; an update lost to a device loss is made again, whole.

const pixelsOf = new WeakMap<RawPixels, string>();

/** A `width` × `height` image called `label`. */
function image(label: string, width = 4, height = 4): RawPixels {
    const pixels = { width, height, data: new Uint8ClampedArray(width * height * 4) };
    pixelsOf.set(pixels, label);
    return pixels;
}

function harness() {
    const renderer = new FakeRenderer({ label: (pixels) => pixelsOf.get(pixels) ?? "?" });
    const published: string[] = [];
    const unpublished: string[] = [];
    const errors: string[] = [];
    const queue = new UploadQueue<string>({
        target: renderer,
        onPublish: (slot, tag) => published.push(`${slot}=${tag}`),
        onUnpublish: (slot) => unpublished.push(slot),
        onError: (slot, error) => errors.push(`${slot}: ${String(error)}`),
    });
    /** A request for raw `pixels`, tagged with their label, sending `region` when given. */
    const raw = (pixels: RawPixels, region?: PixelRect) => (): Upload<string> => ({
        pixels,
        tag: pixelsOf.get(pixels) ?? "?",
        ...(region ? { region } : {}),
    });
    /** The update calls so far: `slot<label@x,y wxh`. */
    const updates = () =>
        renderer.calls
            .filter((call) => call.kind === "update")
            .map((call) => {
                const r = call.region!;
                return `${call.id}<${call.source.label}@${r.destinationX},${r.destinationY} ${r.width}x${r.height}`;
            });
    return { renderer, queue, published, unpublished, errors, raw, updates };
}

describe("raw slot uploads: editable textures", () => {
    it("makes the texture once at the image's size and writes the whole image into it", async () => {
        const { renderer, queue, published, raw, updates } = harness();
        queue.request("ed:f:0", raw(image("a")));
        await flush();
        expect(renderer.created).toEqual([
            { id: "ed:f:0", width: 4, height: 4, sampling: undefined },
        ]);
        expect(updates()).toEqual(["ed:f:0<a@0,0 4x4"]);
        expect(published).toEqual([]);

        renderer.inFlight("ed:f:0").resolve();
        await flush();
        expect(published).toEqual(["ed:f:0=a"]);
        expect(queue.published("ed:f:0")).toBe("a");
        expect(queue.stats).toMatchObject({ created: 1, updates: 1, regions: 0 });
    });

    it("writes the next image of the same size in place, as the region the request names", async () => {
        const { renderer, queue, published, raw, updates } = harness();
        queue.request("ed:f:0", raw(image("a")));
        await flush();
        renderer.inFlight("ed:f:0").resolve();
        await flush();

        queue.request("ed:f:0", raw(image("b"), { x: 1, y: 2, width: 2, height: 1 }));
        await flush();
        expect(renderer.created).toHaveLength(1);
        expect(renderer.released).toEqual([]);
        expect(updates()).toEqual(["ed:f:0<a@0,0 4x4", "ed:f:0<b@1,2 2x1"]);
        // The region is read from the same place in the source.
        const call = renderer.inFlight("ed:f:0");
        expect(call.region).toEqual({
            sourceX: 1,
            sourceY: 2,
            width: 2,
            height: 1,
            destinationX: 1,
            destinationY: 2,
        });
        // In flight, the slot is still said to show the image before.
        expect(queue.published("ed:f:0")).toBe("a");
        call.resolve();
        await flush();
        expect(published).toEqual(["ed:f:0=a", "ed:f:0=b"]);
        expect(queue.stats).toMatchObject({ created: 1, updates: 2, regions: 1 });
    });

    it("sends the whole image when the texture is made, whatever region the request names", async () => {
        const { renderer, queue, raw, updates } = harness();
        queue.request("ed:f:0", raw(image("a"), { x: 1, y: 1, width: 1, height: 1 }));
        await flush();
        renderer.inFlight("ed:f:0").resolve();
        await flush();
        expect(updates()).toEqual(["ed:f:0<a@0,0 4x4"]);
        expect(queue.stats.regions).toBe(0);
    });

    it("passes the slot's sampling to createTexture, and makes the texture again when it changes", async () => {
        const { renderer, queue, updates } = harness();
        const a = image("a");
        queue.request("ed:f:0", () => ({ pixels: a, tag: "a", sampling: { address: "repeat" } }));
        await flush();
        renderer.inFlight("ed:f:0").resolve();
        await flush();
        queue.request("ed:f:0", () => ({ pixels: a, tag: "a2" }));
        await flush();
        expect(renderer.created.map((call) => call.sampling)).toEqual([
            { address: "repeat" },
            undefined,
        ]);
        expect(renderer.released).toEqual(["ed:f:0"]);
        expect(updates()).toEqual(["ed:f:0<a@0,0 4x4", "ed:f:0<a@0,0 4x4"]);
    });

    it("releases the texture and makes it again at another size, unpublishing the slot first", async () => {
        const { renderer, queue, published, unpublished, raw, updates } = harness();
        queue.request("ed:f:0", raw(image("a")));
        await flush();
        renderer.inFlight("ed:f:0").resolve();
        await flush();

        queue.request("ed:f:0", raw(image("wide", 8, 2), { x: 0, y: 0, width: 1, height: 1 }));
        await flush();
        expect(unpublished).toEqual(["ed:f:0"]);
        expect(queue.published("ed:f:0")).toBeUndefined();
        expect(renderer.released).toEqual(["ed:f:0"]);
        expect(renderer.created.map((call) => `${call.width}x${call.height}`)).toEqual([
            "4x4",
            "8x2",
        ]);
        // Whole: the new texture holds nothing yet.
        expect(updates()).toEqual(["ed:f:0<a@0,0 4x4", "ed:f:0<wide@0,0 8x2"]);
        renderer.inFlight("ed:f:0").resolve();
        await flush();
        expect(published).toEqual(["ed:f:0=a", "ed:f:0=wide"]);
    });

    it("makes the texture again after a release, without unpublishing (the caller released it)", async () => {
        const { renderer, queue, unpublished, raw, updates } = harness();
        queue.request("ed:f:0", raw(image("a")));
        await flush();
        renderer.inFlight("ed:f:0").resolve();
        await flush();
        queue.release("ed:f:0");
        queue.request("ed:f:0", raw(image("b"), { x: 0, y: 0, width: 1, height: 1 }));
        await flush();
        expect(unpublished).toEqual([]);
        expect(renderer.created).toHaveLength(2);
        expect(updates()).toEqual(["ed:f:0<a@0,0 4x4", "ed:f:0<b@0,0 4x4"]);
    });

    it("publishes nothing and writes nothing when the slot is released while its texture is made", async () => {
        const { renderer, queue, published, raw, updates } = harness();
        let make: () => void = () => undefined;
        const create = renderer.createTexture.bind(renderer);
        renderer.createTexture = (...args) =>
            new Promise<void>((resolve, reject) => {
                make = () => void create(...args).then(resolve, reject);
            });
        queue.request("ed:f:0", raw(image("a")));
        await flush();
        queue.release("ed:f:0");
        make();
        await flush();
        expect(updates()).toEqual([]);
        expect(published).toEqual([]);
        expect(queue.busy()).toBe(false);
    });
});

describe("raw slot uploads: failures", () => {
    it("makes an update lost to a device loss again, whole, and reports nothing", async () => {
        const { renderer, queue, published, errors, raw, updates } = harness();
        queue.request("ed:f:0", raw(image("a")));
        await flush();
        renderer.inFlight("ed:f:0").resolve();
        await flush();

        queue.request("ed:f:0", raw(image("b"), { x: 1, y: 1, width: 2, height: 2 }));
        await flush();
        renderer.inFlight("ed:f:0").reject(new Error("WebGPU generation cancelled"));
        await flush();
        expect(updates()).toEqual(["ed:f:0<a@0,0 4x4", "ed:f:0<b@1,1 2x2", "ed:f:0<b@0,0 4x4"]);
        expect(errors).toEqual([]);
        expect(queue.failed("ed:f:0")).toBe(false);
        expect(queue.busy("ed:f:0")).toBe(true);
        renderer.inFlight("ed:f:0").resolve();
        await flush();
        expect(published).toEqual(["ed:f:0=a", "ed:f:0=b"]);
        expect(queue.stats).toMatchObject({ retried: 1, failed: 0 });
    });

    it("lets a newer request carry the change when an update is lost, and sends it whole", async () => {
        const { renderer, queue, published, raw, updates } = harness();
        queue.request("ed:f:0", raw(image("a")));
        await flush();
        renderer.inFlight("ed:f:0").resolve();
        await flush();
        queue.request("ed:f:0", raw(image("b"), { x: 1, y: 1, width: 1, height: 1 }));
        await flush();
        queue.request("ed:f:0", raw(image("c"), { x: 2, y: 2, width: 1, height: 1 }));
        renderer.inFlight("ed:f:0").reject(new Error("WebGPU device is no longer available"));
        await flush();
        expect(updates().slice(2)).toEqual(["ed:f:0<c@0,0 4x4"]);
        renderer.inFlight("ed:f:0").resolve();
        await flush();
        expect(published).toEqual(["ed:f:0=a", "ed:f:0=c"]);
    });

    it("closes the slot on any other rejected update, and forgets its texture", async () => {
        const { renderer, queue, errors, raw } = harness();
        queue.request("ed:f:0", raw(image("a")));
        await flush();
        renderer.inFlight("ed:f:0").reject(new Error("validation failed"));
        await flush();
        expect(errors).toEqual(["ed:f:0: Error: validation failed"]);
        expect(queue.failed("ed:f:0")).toBe(true);
        queue.request("ed:f:0", raw(image("b")));
        await flush();
        expect(renderer.calls).toHaveLength(1);
        expect(queue.stats.dropped).toBe(1);
    });

    it("sends the whole image after an update that did not resolve (aborted by a release)", async () => {
        const { renderer, queue, raw, updates } = harness();
        queue.request("ed:f:0", raw(image("a")));
        await flush();
        renderer.inFlight("ed:f:0").resolve();
        await flush();
        queue.request("ed:f:0", raw(image("b"), { x: 0, y: 0, width: 1, height: 1 }));
        await flush();
        queue.release("ed:f:0");
        await flush();
        queue.request("ed:f:0", raw(image("c"), { x: 3, y: 3, width: 1, height: 1 }));
        await flush();
        expect(updates()).toEqual(["ed:f:0<a@0,0 4x4", "ed:f:0<b@0,0 1x1", "ed:f:0<c@0,0 4x4"]);
    });
});
