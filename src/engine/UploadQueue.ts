// The upload queue of SPEC §6.4, one per renderer instance. Every upload of a slot goes through
// here: one in flight per slot, the newest request wins, and a slot's release is ordered with
// the work in flight. A slot is uploaded either whole with `texture()` (a bitmap), or as raw
// RGBA8 pixels into an editable texture (`createTexture` + `updateTexture`, NGNE 0.3.1),
// whole or as a region (issue #9). Single flight keeps a slot within NGNE's 32 pending updates
// and builds only the newest request. Used by the viewport and by the preview panel (SE-054).

/**
 * NGNE's `TextureSampling` (0.4.0): fixed for the life of a registration, nearest and clamp
 * when absent. The checkerboard is the one slot that passes it (SPEC §6.4).
 */
export interface TextureSampling {
    readonly filter?: "nearest" | "linear";
    readonly address?: "clamp" | "repeat";
}

/**
 * NGNE's `RgbaPixels` (0.3.1): tightly packed straight-alpha sRGB RGBA8 rows, top row first.
 * `updateTexture` copies the region it is given before its promise is returned.
 */
export interface RawPixels {
    readonly width: number;
    readonly height: number;
    readonly data: Uint8Array | Uint8ClampedArray;
}

/** NGNE's `TextureRegion`: a source rectangle and where it lands in the texture. */
export interface TextureRegion {
    readonly sourceX: number;
    readonly sourceY: number;
    readonly width: number;
    readonly height: number;
    readonly destinationX: number;
    readonly destinationY: number;
}

/** A rectangle of an image, in its pixels. */
export interface PixelRect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/**
 * What the queue needs of a renderer: `WebGPURenderer.texture`, `createTexture`,
 * `updateTexture` and `releaseTexture` (SPEC §6.1).
 */
export interface TextureTarget {
    texture(
        id: string,
        source: ImageBitmap,
        signal?: AbortSignal,
        sampling?: TextureSampling,
    ): Promise<void>;
    /**
     * Registers a transparent editable texture of a fixed size (NGNE 0.3.0); `id` must hold
     * nothing. Resolves once it can be drawn and updated.
     */
    createTexture(
        id: string,
        width: number,
        height: number,
        signal?: AbortSignal,
        sampling?: TextureSampling,
    ): Promise<void>;
    /**
     * Writes a region of `source` into the editable texture of `id` in place (NGNE 0.3.1 raw
     * RGBA8). The region is copied before the call returns; the write may be drawn before the
     * promise settles. A rejection after the write was submitted removes the registration.
     */
    updateTexture(
        id: string,
        source: RawPixels,
        region: TextureRegion,
        signal?: AbortSignal,
    ): Promise<void>;
    /**
     * Removes the manual texture of `id` at once and invalidates NGNE's pending work for it
     * (NGNE 0.3.0). Throws only for a failed or disposed renderer.
     */
    releaseTexture(id: string): void;
}

/**
 * One image for a slot: a whole image for `texture()`, raw pixels for the slot's editable
 * texture, or a transfer of the slot's own. A transfer keeps a release decided when the upload
 * starts (a frame the document no longer has) in order with the slot's other uploads.
 */
export type Upload<Tag> = {
    /**
     * What the image is: the key of a frame, the frame rectangles of an atlas. It becomes
     * `published(slot)` when the upload resolves and not before, so whoever draws from it
     * never pairs new metadata with the old texture.
     */
    tag: Tag;
} & (
    | {
          /** The source of `texture()`. The queue closes it when the upload settles. */
          bitmap: ImageBitmap;
          /** Passed to `texture()`; a slot passes the same with every upload. */
          sampling?: TextureSampling;
          pixels?: undefined;
          transfer?: undefined;
      }
    | {
          /**
           * The whole image, for the slot's editable texture. The queue makes the texture
           * (`createTexture`) when the slot has none of this size and sampling, releasing
           * the one it had, and then writes the pixels into it (`updateTexture`). NGNE copies
           * them at that call; until then they must not be written to except with changes a
           * later upload of the slot carries.
           */
          pixels: RawPixels;
          /**
           * The part of `pixels` that changed since the slot's previous raw upload read its
           * pixels, when the caller knows it and that upload was of the same image; the
           * whole image when absent. Sent whole anyway when the texture is made here or
           * the previous update did not resolve.
           */
          region?: PixelRect;
          /** Passed to `createTexture`; a slot passes the same with every upload. */
          sampling?: TextureSampling;
          bitmap?: undefined;
          transfer?: undefined;
      }
    | {
          /**
           * Runs instead of `texture()`, whatever happened meanwhile; it owns its sources and
           * closes them. `signal` aborts when the slot is released or the queue disposed.
           */
          transfer(signal: AbortSignal): Promise<void>;
          bitmap?: undefined;
          pixels?: undefined;
      }
);

/**
 * Makes the image of a request. It runs when the upload starts, not when it is requested, so
 * it reads the newest CPU state; a request replaced before its turn is never built.
 */
export type UploadBuilder<Tag> = () => Upload<Tag> | Promise<Upload<Tag>>;

export interface UploadQueueOptions<Tag> {
    target: TextureTarget;
    /** An upload resolved: the texture of `slot` now shows what `tag` describes. */
    onPublish?(slot: string, tag: Tag): void;
    /**
     * The editable texture of `slot` is released to be made again at another size or
     * sampling: nothing may be drawn from it until its next `onPublish`. `published(slot)` is
     * already undefined. Not called for `release`, whose caller knows.
     */
    onUnpublish?(slot: string): void;
    /**
     * A builder threw, or the upload rejected for a reason other than "superseded", an abort,
     * a disposed renderer or a release. Called once per failure; the upload is not tried
     * again. `failed(slot)` tells the two apart: it is true only after a rejected upload.
     */
    onError?(slot: string, error: unknown): void;
}

/** Counters of a queue, for tests and measurements. */
export interface UploadQueueStats {
    /** `request` calls accepted. */
    requested: number;
    /** Requests replaced by a newer one before their upload started. */
    replaced: number;
    /** Requests dropped because their slot had failed on this renderer. */
    dropped: number;
    /** Uploads started (builder called). */
    started: number;
    /** Uploads that resolved. */
    published: number;
    /** Rejections ignored: superseded, aborted, released, or after the queue was disposed. */
    ignored: number;
    /** Failures handed to `onError`. */
    failed: number;
    /** `release` calls that released a texture. */
    released: number;
    /** `updateTexture` calls (raw uploads), whole or region. */
    updates: number;
    /** Of `updates`, those that sent a region rather than the whole image. */
    regions: number;
    /** Editable textures made (`createTexture`). */
    created: number;
    /** Raw updates lost to a device loss and asked for again (whole). */
    retried: number;
}

/** What NGNE holds for a slot, as far as this queue made it. */
type Registration =
    { kind: "snapshot" } | { kind: "editable"; width: number; height: number; sampling: string };

interface SlotState<Tag> {
    /** The loop of this slot runs: an upload is in flight, or about to start. */
    running: boolean;
    /** The newest request that has not started. */
    queued: UploadBuilder<Tag> | null;
    /** Raised by `release`: an upload started under an older token publishes nothing. */
    token: number;
    /** The token of the upload in flight; null when none is. */
    current: number | null;
    /** Aborts the upload in flight. */
    abort: AbortController | null;
    /** The last upload that resolved since the slot was last released. */
    published: { tag: Tag } | null;
    /** The upload failed: no further upload on this renderer. */
    failed: boolean;
    /** The texture NGNE holds for the slot; null when none (never made, or released). */
    registration: Registration | null;
    /**
     * The editable texture may not hold every raw update sent so far (one is in flight, or
     * one was lost): the next raw upload sends the whole image.
     */
    whole: boolean;
}

type Outcome<Tag> =
    | { kind: "published"; tag: Tag }
    | { kind: "ignored" }
    /** A raw update lost to a device loss: the same request is made again. */
    | { kind: "lost" }
    /** "failed": the upload rejected. "unbuilt": the builder threw. */
    | { kind: "failed" | "unbuilt"; error: unknown };

function messageOf(error: unknown): string {
    if (typeof error === "object" && error !== null && "message" in error) {
        return String(error.message);
    }
    return String(error);
}

function isAbort(error: unknown): boolean {
    return typeof error === "object" && error !== null && "name" in error
        ? error.name === "AbortError"
        : false;
}

/**
 * NGNE's words for an update whose device was lost while it was validated: the texture keeps
 * its previous accepted image through the recovery, and the update may be made again
 * (`updateTexture`, browser and presentation contract).
 */
function isLoss(error: unknown): boolean {
    return /generation cancelled|no longer available/i.test(messageOf(error));
}

function samplingKey(sampling: TextureSampling | undefined): string {
    return `${sampling?.filter ?? "nearest"}/${sampling?.address ?? "clamp"}`;
}

/**
 * Single-flight, latest-wins uploads into the texture slots of one renderer (SPEC §6.4):
 *
 * - One upload in flight per slot. A request made meanwhile waits; a newer one replaces it.
 *   Slots do not wait for each other.
 * - The source bitmap of a `texture()` upload is closed when its upload settles.
 * - Raw pixels go into the slot's editable texture, made (`createTexture`) when the slot has
 *   none of their size and sampling: the texture it had is released first, and `onUnpublish`
 *   tells the owner. Then `updateTexture` writes the region the upload names, or the whole
 *   image when the texture was just made or the previous update did not resolve. An update
 *   lost to a device loss is asked for again, whole, once nothing newer waits.
 * - A rejection with "superseded" or an abort is ignored. Any other rejection goes to
 *   `onError` once and marks the slot failed: requests for it are dropped from then on,
 *   because it is retried only on a fresh renderer (with a fresh queue).
 * - `release(slot)` releases the slot's texture (NGNE `releaseTexture`): a waiting request is
 *   forgotten, the upload in flight is aborted and can publish nothing, and `published(slot)`
 *   is undefined at once. A later request starts once that upload has settled.
 * - `published(slot)` changes only when an upload resolves, and on `release`.
 * - `busy()` is true exactly while an upload that can still publish is in flight or waiting,
 *   and `idle()` resolves exactly when it is false, so `while (queue.busy()) await
 *   queue.idle()` always ends.
 * - The queue ends with its renderer: after `dispose` nothing is published and no callback
 *   is called, and it is not busy. Calls already inside NGNE settle on their own; their
 *   bitmaps are still closed.
 * - A callback that throws is written to the console and does not stop its slot.
 */
export class UploadQueue<Tag> {
    readonly stats: UploadQueueStats = {
        requested: 0,
        replaced: 0,
        dropped: 0,
        started: 0,
        published: 0,
        ignored: 0,
        failed: 0,
        released: 0,
        updates: 0,
        regions: 0,
        created: 0,
        retried: 0,
    };
    readonly #target: TextureTarget;
    readonly #onPublish: ((slot: string, tag: Tag) => void) | undefined;
    readonly #onUnpublish: ((slot: string) => void) | undefined;
    readonly #onError: ((slot: string, error: unknown) => void) | undefined;
    readonly #slots = new Map<string, SlotState<Tag>>();
    #waiters: (() => void)[] = [];
    #disposed = false;

    constructor(options: UploadQueueOptions<Tag>) {
        this.#target = options.target;
        this.#onPublish = options.onPublish;
        this.#onUnpublish = options.onUnpublish;
        this.#onError = options.onError;
    }

    /** True after `dispose`. */
    get disposed(): boolean {
        return this.#disposed;
    }

    /**
     * Asks for `slot` to show the image `build` makes. The upload starts in a later
     * microtask at the earliest, so of several requests made in one task only the last is
     * built. Ignored after `dispose` and for a failed slot.
     */
    request(slot: string, build: UploadBuilder<Tag>): void {
        if (this.#disposed) return;
        const state = this.#state(slot);
        if (state.failed) {
            this.stats.dropped++;
            return;
        }
        this.stats.requested++;
        if (state.queued) this.stats.replaced++;
        state.queued = build;
        if (!state.running) void this.#run(slot, state);
    }

    /**
     * Releases the texture of `slot` (NGNE `releaseTexture`, SPEC §6.4): nothing is drawn
     * from it any more. A waiting request is forgotten and the upload in flight is aborted;
     * whatever it settles with is ignored. A slot never asked for has nothing to release.
     * Ignored after `dispose`.
     */
    release(slot: string): void {
        if (this.#disposed) return;
        const state = this.#slots.get(slot);
        if (!state) return;
        state.queued = null;
        state.token++;
        state.published = null;
        state.registration = null;
        state.abort?.abort();
        try {
            this.#target.releaseTexture(slot);
            this.stats.released++;
        } catch {
            // Only a failed or disposed renderer throws here: it is replaced or gone, and
            // has already reported why.
        }
        if (!this.busy()) this.#wake();
    }

    /** The tag of the last upload of `slot` that resolved; undefined until the first one. */
    published(slot: string): Tag | undefined {
        return this.#slots.get(slot)?.published?.tag;
    }

    /** True while a request for `slot` has not started: its texture is about to be replaced. */
    pending(slot: string): boolean {
        return this.#slots.get(slot)?.queued != null;
    }

    /**
     * True while an upload that can still publish is in flight or waiting, for `slot` or for
     * any slot. False at once after `dispose`, whatever is still inside NGNE.
     */
    busy(slot?: string): boolean {
        if (this.#disposed) return false;
        if (slot !== undefined) {
            const state = this.#slots.get(slot);
            return state ? this.#busy(state) : false;
        }
        for (const state of this.#slots.values()) if (this.#busy(state)) return true;
        return false;
    }

    /** True once an upload failed for `slot`: it takes no more uploads on this renderer. */
    failed(slot: string): boolean {
        return this.#slots.get(slot)?.failed ?? false;
    }

    /** Resolves when `busy()` is false: at once when it already is. */
    idle(): Promise<void> {
        if (!this.busy()) return Promise.resolve();
        return new Promise((resolve) => this.#waiters.push(resolve));
    }

    /**
     * Ends the queue with its renderer: waiting requests are forgotten, uploads in flight are
     * aborted, nothing is published and no callback is called from here on. `busy()` is
     * false and every `idle()` resolves, at once. A call already inside NGNE settles on its
     * own and its bitmap is closed then.
     */
    dispose(): void {
        if (this.#disposed) return;
        this.#disposed = true;
        for (const state of this.#slots.values()) {
            state.queued = null;
            state.abort?.abort();
        }
        this.#wake();
    }

    #busy(state: SlotState<Tag>): boolean {
        if (state.queued !== null) return true;
        // The loop of the slot is about to start (`#run` waits a microtask), or an upload
        // that can still publish is in flight.
        return state.running && (state.current === null || state.current === state.token);
    }

    #state(slot: string): SlotState<Tag> {
        let state = this.#slots.get(slot);
        if (!state) {
            state = {
                running: false,
                queued: null,
                token: 0,
                current: null,
                abort: null,
                published: null,
                failed: false,
                registration: null,
                whole: false,
            };
            this.#slots.set(slot, state);
        }
        return state;
    }

    #wake(): void {
        for (const resolve of this.#waiters.splice(0)) resolve();
    }

    /** A callback of the owner. One that throws is reported and does not stop the slot. */
    #call(callback: () => void): void {
        try {
            callback();
        } catch (error) {
            console.error("UploadQueue: a callback threw.", error);
        }
    }

    #ignored(error: unknown, signal: AbortSignal): boolean {
        if (this.#disposed || signal.aborted || isAbort(error)) return true;
        // NGNE: "Texture replacement superseded: <id>", "WebGPU renderer is disposed".
        return /superseded|disposed/i.test(messageOf(error));
    }

    async #run(slot: string, state: SlotState<Tag>): Promise<void> {
        state.running = true;
        try {
            // Not in the task of the request: every listener of the change that asked for
            // the upload has run before the builder reads the CPU state.
            await Promise.resolve();
            while (state.queued && !this.#disposed) {
                const build = state.queued;
                state.queued = null;
                this.stats.started++;
                const token = state.token;
                const abort = new AbortController();
                state.current = token;
                state.abort = abort;
                const outcome = await this.#upload(slot, state, build, abort.signal, token);
                state.current = null;
                state.abort = null;
                // Released meanwhile: nothing of it is published or reported.
                const current = token === state.token && !abort.signal.aborted;
                if (current && outcome.kind === "lost") {
                    // Made again once the device is back (NGNE waits for it), whole; a newer
                    // request waiting carries the change already.
                    this.stats.retried++;
                    state.queued ??= build;
                    continue;
                }
                this.#settled(slot, state, current ? outcome : { kind: "ignored" });
            }
        } finally {
            // Whatever happened above, the slot is not left running and waiters are told.
            state.running = false;
            state.current = null;
            state.abort = null;
            if (this.#disposed) state.queued = null;
            if (!this.busy()) this.#wake();
        }
    }

    /** Records what an upload ended with and tells the owner. Nothing after `dispose`. */
    #settled(slot: string, state: SlotState<Tag>, outcome: Outcome<Tag>): void {
        if (this.#disposed || outcome.kind === "ignored" || outcome.kind === "lost") {
            this.stats.ignored++;
            return;
        }
        if (outcome.kind === "published") {
            const { tag } = outcome;
            state.published = { tag };
            this.stats.published++;
            this.#call(() => this.#onPublish?.(slot, tag));
            return;
        }
        // A builder that threw says nothing about the renderer: only a rejected upload closes
        // the slot.
        if (outcome.kind === "failed") {
            state.failed = true;
            state.queued = null;
        }
        this.stats.failed++;
        const { error } = outcome;
        this.#call(() => this.#onError?.(slot, error));
    }

    async #upload(
        slot: string,
        state: SlotState<Tag>,
        build: UploadBuilder<Tag>,
        signal: AbortSignal,
        token: number,
    ): Promise<Outcome<Tag>> {
        let upload: Upload<Tag>;
        try {
            upload = await build();
        } catch (error) {
            return { kind: "unbuilt", error };
        }
        try {
            if (!(await this.#send(slot, state, upload, signal, token))) return { kind: "ignored" };
            return { kind: "published", tag: upload.tag };
        } catch (error) {
            return this.#failure(error, upload, state, signal, token);
        } finally {
            upload.bitmap?.close();
        }
    }

    /**
     * Sends a built upload to the renderer. Returns false when nothing of it may be published:
     * the slot was released or the queue disposed meanwhile.
     */
    async #send(
        slot: string,
        state: SlotState<Tag>,
        upload: Upload<Tag>,
        signal: AbortSignal,
        token: number,
    ): Promise<boolean> {
        // A transfer runs whatever happened meanwhile: it closes its own sources, and gives up
        // at once when `signal` has aborted.
        if (upload.transfer) {
            await upload.transfer(signal);
            // The transfer released the texture, or made one this queue does not know.
            if (token === state.token) state.registration = null;
            return true;
        }
        if (this.#disposed || signal.aborted) return false;
        if (upload.pixels) return this.#raw(slot, state, upload, signal, token);
        if (upload.sampling) {
            await this.#target.texture(slot, upload.bitmap, signal, upload.sampling);
        } else await this.#target.texture(slot, upload.bitmap, signal);
        if (token === state.token) state.registration = { kind: "snapshot" };
        return true;
    }

    /** What a rejected upload ends as. */
    #failure(
        error: unknown,
        upload: Upload<Tag>,
        state: SlotState<Tag>,
        signal: AbortSignal,
        token: number,
    ): Outcome<Tag> {
        if (this.#ignored(error, signal)) return { kind: "ignored" };
        if (upload.pixels && isLoss(error)) return { kind: "lost" };
        // NGNE removes an editable registration whose write failed, and a failed
        // `createTexture` leaves none.
        if (upload.pixels && token === state.token) state.registration = null;
        return { kind: "failed", error };
    }

    /**
     * Writes raw pixels into the slot's editable texture, made first when the slot has none
     * of their size and sampling. Returns false when the slot was released or the queue
     * disposed meanwhile: nothing of it may be published.
     */
    async #raw(
        slot: string,
        state: SlotState<Tag>,
        upload: { pixels: RawPixels; region?: PixelRect; sampling?: TextureSampling },
        signal: AbortSignal,
        token: number,
    ): Promise<boolean> {
        const { pixels, sampling } = upload;
        const { width, height } = pixels;
        const key = samplingKey(sampling);
        const now = state.registration;
        let region = upload.region;
        if (
            now?.kind !== "editable" ||
            now.width !== width ||
            now.height !== height ||
            now.sampling !== key
        ) {
            if (now) {
                // Its size is fixed: it goes, and nothing is drawn from the slot until the new
                // texture holds the image.
                state.registration = null;
                if (state.published) {
                    state.published = null;
                    this.#call(() => this.#onUnpublish?.(slot));
                }
                this.#target.releaseTexture(slot);
            }
            if (sampling) {
                await this.#target.createTexture(slot, width, height, signal, sampling);
            } else await this.#target.createTexture(slot, width, height, signal);
            this.stats.created++;
            if (token !== state.token || this.#disposed || signal.aborted) return false;
            state.registration = { kind: "editable", width, height, sampling: key };
            region = undefined;
        }
        if (state.whole) region = undefined;
        const rect = region ?? { x: 0, y: 0, width, height };
        // Until this update resolves the texture may lack it: a later upload sends everything.
        state.whole = true;
        this.stats.updates++;
        if (region) this.stats.regions++;
        await this.#target.updateTexture(
            slot,
            pixels,
            {
                sourceX: rect.x,
                sourceY: rect.y,
                width: rect.width,
                height: rect.height,
                destinationX: rect.x,
                destinationY: rect.y,
            },
            signal,
        );
        if (token !== state.token || this.#disposed) return false;
        state.whole = false;
        return true;
    }
}
