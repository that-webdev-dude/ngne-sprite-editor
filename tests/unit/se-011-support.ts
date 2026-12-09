import type {
    RawPixels,
    TextureRegion,
    TextureSampling,
    TextureTarget,
} from "../../src/engine/UploadQueue";
import type {
    ViewportChecker,
    ViewportDocument,
    ViewportPort,
    ViewportView,
} from "../../src/engine/viewport/types";
import type { Scene } from "../../src/engine/viewport/viewportSlots";

// Shared by the SE-011 unit tests: stand-ins for the renderer and the viewport.

/** An `ImageBitmap` as far as the upload queue uses one. */
export interface FakeBitmap {
    label: string;
    closed: boolean;
    close(): void;
}

export function bitmap(label: string): FakeBitmap & ImageBitmap {
    const fake: FakeBitmap = {
        label,
        closed: false,
        close() {
            fake.closed = true;
        },
    };
    return fake as FakeBitmap & ImageBitmap;
}

/**
 * One upload call a test settles by hand: `texture()` with a bitmap, or `updateTexture()` with
 * raw pixels (issue #9), whose `source` is named by the renderer's `label`.
 */
export interface TextureCall {
    kind: "texture" | "update";
    id: string;
    source: FakeBitmap;
    signal: AbortSignal | undefined;
    /**
     * The sampling the texture is registered with: that of the `texture()` call, or of the
     * `createTexture` an update writes into. Undefined for NGNE's default.
     */
    sampling: TextureSampling | undefined;
    /** An update's region; undefined for `texture()`. */
    region?: TextureRegion;
    /** An update's pixels; undefined for `texture()`. */
    pixels?: RawPixels;
    resolve(): void;
    reject(error: unknown): void;
}

/** A `createTexture` call: it resolves at once unless the renderer is told otherwise. */
export interface CreateCall {
    id: string;
    width: number;
    height: number;
    sampling: TextureSampling | undefined;
}

/** What the fake holds for an ID, as NGNE would. */
type Registration =
    | { kind: "snapshot" }
    | { kind: "editable"; width: number; height: number; sampling: TextureSampling | undefined };

/**
 * A renderer whose uploads stay in flight until the test resolves or rejects them. It keeps
 * NGNE's rules for editable textures (browser and presentation contract): `createTexture`
 * needs an ID that holds nothing, `updateTexture` one made by `createTexture`, with a region
 * inside both images; a call that breaks one rejects, as NGNE does.
 */
export class FakeRenderer implements TextureTarget {
    readonly calls: TextureCall[] = [];
    /** `createTexture` calls, in order. */
    readonly created: CreateCall[] = [];
    /** What each ID holds now. */
    readonly registered = new Map<string, Registration>();
    /** False: an aborted call stays in flight until the test settles it. */
    readonly #rejectsOnAbort: boolean;
    readonly #label: (pixels: RawPixels) => string;

    constructor(options: { rejectsOnAbort?: boolean; label?: (pixels: RawPixels) => string } = {}) {
        this.#rejectsOnAbort = options.rejectsOnAbort ?? true;
        this.#label = options.label ?? ((pixels) => `${pixels.width}x${pixels.height}`);
    }

    texture(
        id: string,
        source: ImageBitmap,
        signal?: AbortSignal,
        sampling?: TextureSampling,
    ): Promise<void> {
        return this.#call(
            { kind: "texture", id, source: source as unknown as FakeBitmap, signal, sampling },
            () => {
                if (!signal?.aborted) this.registered.set(id, { kind: "snapshot" });
            },
        );
    }

    createTexture(
        id: string,
        width: number,
        height: number,
        signal?: AbortSignal,
        sampling?: TextureSampling,
    ): Promise<void> {
        this.created.push({ id, width, height, sampling });
        if (signal?.aborted) return Promise.reject(new DOMException("aborted", "AbortError"));
        if (this.registered.has(id)) {
            return Promise.reject(new Error(`Texture ID is reserved or already registered: ${id}`));
        }
        this.registered.set(id, { kind: "editable", width, height, sampling });
        return Promise.resolve();
    }

    updateTexture(
        id: string,
        source: RawPixels,
        region: TextureRegion,
        signal?: AbortSignal,
    ): Promise<void> {
        const held = this.registered.get(id);
        if (held?.kind !== "editable") {
            return Promise.reject(
                new Error(`Texture update requires a createTexture registration: ${id}`),
            );
        }
        const { sourceX, sourceY, width, height, destinationX, destinationY } = region;
        const fits =
            sourceX >= 0 &&
            sourceY >= 0 &&
            width > 0 &&
            height > 0 &&
            sourceX + width <= source.width &&
            sourceY + height <= source.height &&
            destinationX + width <= held.width &&
            destinationY + height <= held.height &&
            source.data.length === source.width * source.height * 4;
        if (!fits) return Promise.reject(new Error("Invalid texture update region"));
        return this.#call(
            {
                kind: "update",
                id,
                source: bitmap(this.#label(source)),
                signal,
                sampling: held.sampling,
                region: { ...region },
                pixels: source,
            },
            () => undefined,
        );
    }

    #call(call: Omit<TextureCall, "resolve" | "reject">, onResolve: () => void): Promise<void> {
        return new Promise((resolve, reject) => {
            this.calls.push({
                ...call,
                resolve: () => {
                    onResolve();
                    resolve();
                },
                reject,
            });
            // As NGNE does: an abort rejects the call.
            if (this.#rejectsOnAbort) {
                call.signal?.addEventListener("abort", () =>
                    reject(new DOMException("aborted", "AbortError")),
                );
            }
        });
    }

    /** IDs `releaseTexture` was called with, in order (NGNE 0.3.0). */
    readonly released: string[] = [];
    /** When set, `releaseTexture` throws it, as a failed or disposed renderer does. */
    releaseThrows: unknown = null;

    releaseTexture(id: string): void {
        if (this.releaseThrows) throw this.releaseThrows;
        this.released.push(id);
        this.registered.delete(id);
    }

    /** The call in flight for a slot. */
    inFlight(id: string): TextureCall {
        const call = this.calls.filter((entry) => entry.id === id).pop();
        if (!call) throw new Error(`No texture() call for ${id}`);
        return call;
    }
}

/** A scene with no document yet, at `scale`, on a 2 px checker of 0x111111 and 0x222222. */
export function testScene(scale = 2): Scene {
    return {
        document: null,
        epoch: 0,
        current: null,
        view: { scale, originX: 10, originY: 20 },
        checker: { a: 0x111111, b: 0x222222, size: 2 },
        background: 0,
    };
}

/** Lets every microtask and promise reaction queued so far run. */
export function flush(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Whether `work` finishes within a few turns of the event loop. Work that waits for
 * something that never comes gives false; work that spins on microtasks lets no timer fire,
 * and the test then ends at its timeout.
 */
export async function ends(work: () => Promise<void>, turns = 5): Promise<boolean> {
    let done = false;
    void work().then(() => {
        done = true;
    });
    for (let turn = 0; turn < turns && !done; turn++) await flush();
    return done;
}

/** A viewport that records what it is told. */
export class RecordingViewport implements ViewportPort {
    readonly calls: string[] = [];
    document: ViewportDocument | null = null;
    current: string | null = null;
    view: ViewportView | null = null;
    checker: ViewportChecker | null = null;
    background: number | null = null;
    readonly invalidated: (readonly string[] | "all")[] = [];

    setDocument(document: ViewportDocument | null): void {
        this.calls.push(document ? `document ${document.width}x${document.height}` : "document -");
        this.document = document;
        // As the viewport does: the frame key went with the document left.
        this.current = null;
    }

    setCurrent(key: string | null): void {
        this.calls.push(`current ${key ?? "-"}`);
        this.current = key;
    }

    invalidate(keys: readonly string[] | "all"): void {
        this.calls.push(`invalidate ${keys === "all" ? "all" : keys.join(",")}`);
        this.invalidated.push(keys);
    }

    setView(view: ViewportView): void {
        this.calls.push(`view ${view.scale}@${view.originX},${view.originY}`);
        this.view = view;
    }

    setChecker(checker: ViewportChecker): void {
        this.calls.push(
            `checker ${checker.a.toString(16)}/${checker.b.toString(16)}/${checker.size}`,
        );
        this.checker = checker;
    }

    setBackground(colour: number): void {
        this.calls.push(`background ${colour.toString(16)}`);
        this.background = colour;
    }

    /** The calls made since the last `take`. */
    take(): string[] {
        return this.calls.splice(0);
    }
}
